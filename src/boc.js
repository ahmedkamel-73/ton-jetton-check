// Minimal BOC (bag of cells) reader + cell hasher.
// Zero dependencies: the tool has to run and be auditable without npm.
//
// Layout follows the TON bag-of-cells format:
//   magic(32) | hasIdx(1) hasCrc32c(1) hasCacheBits(1) flags(2) size(3) | offBytes(8)
//   cells(size) roots(size) absent(size) totalCellSize(offBytes)
//   root_list(roots × size) [index] cellData(totalCellSize) [crc32]
// and each cell is:
//   d1 d2 [hashes][depths] data refs
//   refs = d1 & 7, exotic = d1 & 8, hasHashes = d1 & 16, level = d1 >> 5
//   dataBytes = ceil(d2 / 2), padded = d2 % 2 == 1
//
// Validated against @ton/core during development: same root hash for the
// TEP-74 reference wallet, Tether's wallet code, and a live master contract.

import { createHash } from 'node:crypto';
import { t } from './i18n.js';

const MAGIC = 0xb5ee9c72;

export function isBoc(buf) {
  return buf.length > 6 && buf.readUInt32BE(0) === MAGIC;
}

function popcount(n) {
  let c = 0;
  while (n) {
    c += n & 1;
    n >>= 1;
  }
  return c;
}

export function parseBoc(buf) {
  if (!isBoc(buf)) throw new Error(t('errors.boc_magic'));
  const flagsByte = buf[4];
  const hasIdx = (flagsByte >> 7) & 1;
  const hasCrc = (flagsByte >> 6) & 1;
  const size = flagsByte & 7;
  const offBytes = buf[5];
  if (size < 1 || size > 8 || offBytes < 1 || offBytes > 8) throw new Error(t('errors.boc_header'));

  let p = 6;
  const rd = (n) => {
    if (p + n > buf.length) throw new Error(t('errors.boc_truncated'));
    let v = 0;
    for (let i = 0; i < n; i++) v = v * 256 + buf[p + i];
    p += n;
    return v;
  };

  const cellsN = rd(size);
  const rootsN = rd(size);
  const absent = rd(size);
  const totalSize = rd(offBytes);
  const roots = [];
  for (let i = 0; i < rootsN; i++) roots.push(rd(size));
  if (hasIdx) p += cellsN * offBytes;
  if (p + totalSize > buf.length) throw new Error(t('errors.boc_size'));

  const end = p + totalSize;
  const cells = [];
  for (let i = 0; i < cellsN; i++) {
    if (p + 2 > end) throw new Error(t('errors.boc_cell'));
    const d1 = buf[p];
    const d2 = buf[p + 1];
    p += 2;
    const refsN = d1 & 7;
    const exotic = (d1 & 8) !== 0;
    const hasHashes = (d1 & 16) !== 0;
    const level = d1 >> 5;
    const dataBytes = Math.ceil(d2 / 2);
    const padded = d2 % 2 === 1;

    let hashCount = 0;
    if (hasHashes) hashCount = popcount(level & 7) + 1;
    p += hashCount * 32 + hashCount * 2;

    if (p + dataBytes > end) throw new Error(t('errors.boc_data'));
    const data = buf.subarray(p, p + dataBytes);
    p += dataBytes;

    const refs = [];
    for (let r = 0; r < refsN; r++) refs.push(rd(size));

    cells.push({ d1, d2, refs, data, bytes: dataBytes, padded, exotic, hasHashes, level });
  }
  if (hasCrc) p += 4;
  return { cells, roots, consumed: p };
}

/** Depth of a cell in bytes (longest path to a leaf). */
export function cellDepth(cells, index, cache = new Map()) {
  if (cache.has(index)) return cache.get(index);
  const c = cells[index];
  let d = 0;
  if (c.refs.length) d = 1 + Math.max(...c.refs.map((r) => cellDepth(cells, r, cache)));
  cache.set(index, d);
  return d;
}

/**
 * Representation hash of a cell (TON cell hashing rules, level 0):
 * repr = d1 d2 data [child_depth(2) child_hash(32)]*
 */
export function cellHash(cells, index, cache = new Map(), depthCache = new Map()) {
  if (cache.has(index)) return cache.get(index);
  const c = cells[index];
  if (c.hasHashes || c.level !== 0) {
    throw new Error(t('errors.boc_level'));
  }
  const parts = [Buffer.from([c.d1, c.d2]), c.data];
  const depths = [];
  for (const r of c.refs) {
    const d = cellDepth(cells, r, depthCache);
    depths.push(Buffer.from([Math.floor(d / 256) & 0xff, d & 0xff]));
  }
  parts.push(...depths);
  for (const r of c.refs) parts.push(cellHash(cells, r, cache, depthCache));
  const h = createHash('sha256').update(Buffer.concat(parts)).digest();
  cache.set(index, h);
  return h;
}

export function bocRootHash(buf) {
  const { cells, roots } = parseBoc(buf);
  return cellHash(cells, roots[0]);
}

/** True when the root cell is an exotic library reference (code stored as a library). */
export function rootLibraryHash(buf) {
  const { cells, roots } = parseBoc(buf);
  const c = cells[roots[0]];
  if (!c.exotic || c.bytes !== 33 || c.data[0] !== 0x02) return null;
  return c.data.subarray(1, 33).toString('hex');
}
