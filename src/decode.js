// Decoders for what toncenter returns from get_jetton_data.
// Everything here works on the raw stack the node gave us; nothing is guessed.
import { t } from './i18n.js';

import { createHash } from 'node:crypto';

/** toncenter returns numbers as ["num", "0x…"] (sometimes decimal). */
export function stackNum(item) {
  if (!Array.isArray(item)) throw new Error(t('errors.stack_item'));
  const [type, value] = item;
  if (type !== 'num') throw new Error(t('errors.expect_num', { type }));
  const s = String(value);
  if (s.startsWith('-0x') || s.startsWith('-0X')) return -BigInt(s.slice(3));
  if (s.startsWith('0x') || s.startsWith('0X')) return BigInt(s);
  return BigInt(s);
}

/** A cell stack item -> { buf, bits }. toncenter gives the parsed tree in .object. */
export function cellBits(item) {
  if (!Array.isArray(item)) throw new Error(t('errors.stack_item'));
  const [type, cell] = item;
  if (type !== 'cell') throw new Error(t('errors.expect_cell', { type }));
  const obj = cell?.object;
  if (obj?.data?.b64) {
    return { buf: Buffer.from(obj.data.b64, 'base64'), bits: Number(obj.data.len ?? 0) };
  }
  if (cell?.bytes) {
    // Cell came back only as a serialized BOC; the caller should use the raw bytes.
    return { buf: Buffer.from(cell.bytes, 'base64'), bits: null };
  }
  throw new Error(t('errors.empty_cell'));
}

class BitReader {
  constructor(buf, bits) {
    this.buf = buf;
    this.bits = bits ?? buf.length * 8;
    this.pos = 0;
  }
  read(n) {
    let v = 0;
    for (let i = 0; i < n; i++) {
      const p = this.pos + i;
      if (p >= this.bits) throw new Error(t('errors.cell_short'));
      const bit = (this.buf[p >> 3] >> (7 - (p & 7))) & 1;
      v = v * 2 + bit;
    }
    this.pos += n;
    return v;
  }
}

/** MsgAddress slice -> { kind: 'none' | 'std' | 'other', raw, workchain, hash } */
export function decodeMsgAddress(item) {
  // toncenter بيرجع admin_address أحيانًا كـ slice أو كـ tvm.list مش كخلية.
  // لو الشكل مش خلية بنحاول نفكّه، ولو مقدرناش بنقول «مش معروف» —
  // مش بنقراها «مفيش أدمن»، لأن ده ادعاء غلط على عملة ليها أدمن.
  if (Array.isArray(item) && (item[0] === 'list' || item[0] === 'tuple')) {
    const elements = item[1]?.elements;
    if (Array.isArray(elements) && elements.length > 0) {
      const inner = elements[0];
      if (Array.isArray(inner) && (inner[0] === 'cell' || inner[0] === 'slice')) {
        return decodeMsgAddress(inner);
      }
      // عنصر واحد ممكن يكون {"bytes": ..., "@type": ...} من غير الغلاف
      if (inner && typeof inner === 'object' && (inner.bytes || inner.object)) {
        return decodeMsgAddress(['cell', inner]);
      }
    }
    return { kind: 'unknown', reason: 'list' };
  }
  if (Array.isArray(item) && item[0] === 'slice') {
    return decodeMsgAddress(['cell', item[1]]);
  }
  const { buf, bits } = cellBits(item);
  const r = new BitReader(buf, bits);
  const tag = r.read(2);
  if (tag === 0) return { kind: 'none' };
  if (tag !== 2) return { kind: 'other', tag };
  const anycast = r.read(1);
  if (anycast) {
    const depth = r.read(5);
    r.read(1 << depth);
  }
  const wc = r.read(8);
  const workchain = wc > 127 ? wc - 256 : wc;
  const hash = Buffer.alloc(32);
  for (let i = 0; i < 32; i++) hash[i] = r.read(8);
  return { kind: 'std', workchain, hash, raw: `${workchain}:${hash.toString('hex')}` };
}

/** TEP-64 content cell -> 'onchain' | 'offchain' | 'unknown'. */
export function contentKind(item) {
  try {
    const { buf } = cellBits(item);
    if (!buf.length) return 'unknown';
    if (buf[0] === 0x00) return 'onchain';
    if (buf[0] === 0x01) return 'offchain';
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

/** Reads a snake-encoded UTF-8 string starting at `skipBytes` of a cell tree. */
export function snakeString(cell, skipBytes = 0) {
  const chunks = [];
  let cur = cell;
  let skip = skipBytes;
  while (cur?.data?.b64) {
    const buf = Buffer.from(cur.data.b64, 'base64');
    chunks.push(skip ? buf.subarray(skip) : buf);
    skip = 0;
    cur = cur.refs?.[0] ?? null;
  }
  return Buffer.concat(chunks).toString('utf8').replace(/\u0000+$/g, '').trim();
}

export function offchainUri(item) {
  try {
    const cell = item?.[1]?.object;
    if (!cell) return null;
    return snakeString(cell, 1) || null;
  } catch {
    return null;
  }
}

/**
 * The 5th stack item of get_jetton_data is the jetton-wallet code.
 * Two shapes exist:
 *  - a library reference (exotic cell, 8-bit type 0x02 + 256-bit library hash):
 *    the actual code lives in a masterchain library, not in the jetton.
 *  - inline code: we fingerprint the serialized cell.
 */
export function decodeWalletCode(item) {
  const cell = item?.[1];
  if (!cell) return { kind: 'unknown' };

  const obj = cell.object;
  if (obj?.data?.b64) {
    const buf = Buffer.from(obj.data.b64, 'base64');
    const bits = Number(obj.data.len ?? 0);
    if (obj.special && bits === 264 && buf[0] === 0x02 && buf.length >= 33) {
      const hash = Buffer.from(buf.subarray(1, 33));
      return {
        kind: 'library',
        hash: hash.toString('hex'),
        hashB64: hash.toString('base64'),
      };
    }
    if (obj.special && buf[0] === 0x01) return { kind: 'pruned' };
  }

  if (cell.bytes) {
    const boc = Buffer.from(cell.bytes, 'base64');
    return {
      kind: 'inline',
      boc,
    };
  }
  return { kind: 'unknown' };
}
