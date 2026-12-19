// قراءة تخزين عقد الماستر من الخلية نفسها، مش من شكل JSON بيرجعه RPC.
// الـget-method بترجّع الستاك بأشكال مختلفة من عقدة للتانية (شوفنا
// admin_address بيرجع list فاضي مكان خلية)، فاللي بيقرا الحقيقة هو:
//   1) الخلية اللي رجّعها الـget-method نفسها، بنفكّ بتاتها بنفسنا
//   2) data cell بتاع الحساب، بنفكّ تخطيط التخزين بنفسنا
// ومفيش حكم من شكل JSON.

import { parseBoc } from './boc.js';

/** قارئ بتات على خلية TON. bitLen بالبتات الحقيقية. */
export class Bits {
  constructor(buf, bitLen) {
    this.buf = buf;
    this.len = bitLen ?? buf.length * 8;
    this.pos = 0;
  }

  left() {
    return this.len - this.pos;
  }

  need(n) {
    if (this.pos + n > this.len) {
      throw new Error(`bits: عايز ${n} وفاضل ${this.left()}`);
    }
  }

  bit() {
    this.need(1);
    const b = (this.buf[this.pos >> 3] >> (7 - (this.pos & 7))) & 1;
    this.pos += 1;
    return b;
  }

  uint(n) {
    this.need(n);
    let v = 0;
    for (let i = 0; i < n; i += 1) v = v * 2 + this.bit();
    return v;
  }

  /** nBytes بايت كرقم واحد. */
  big(nBytes) {
    this.need(nBytes * 8);
    let v = 0n;
    for (let i = 0; i < nBytes; i += 1) v = (v << 8n) | BigInt(this.uint(8));
    return v;
  }

  int8() {
    const u = this.uint(8);
    return u > 127 ? u - 256 : u;
  }

  /** n بت كبايتات (بأقصى اليسار). */
  bitsHex(n) {
    this.need(n);
    const out = [];
    for (let i = 0; i < n; i += 8) {
      let v = 0;
      for (let j = 0; j < 8; j += 1) v = (v << 1) | (i + j < n ? this.bit() : 0);
      out.push(v.toString(16).padStart(2, '0'));
    }
    return out.join('');
  }
}

/**
 * MsgAddress (TL-B):
 *   addr_none$00
 *   addr_extern$01 len:(## 9) address:(bits len)
 *   addr_std$10 anycast:(Maybe Anycast) workchain:int8 address:bits256
 *   addr_var$11 anycast:(Maybe Anycast) len:(## 9) workchain:int32 address:(bits len)
 * Anycast = depth:(#<= 30) rewrite_pfx:(bits depth)
 */
export function readAddress(r) {
  const tag = r.uint(2);
  if (tag === 0) return { kind: 'none' };
  if (tag === 1) {
    const len = r.uint(9);
    r.need(len);
    r.pos += len;
    return { kind: 'extern' };
  }
  const anycast = r.bit();
  if (anycast) {
    const depth = r.uint(5);
    r.need(depth);
    r.pos += depth;
  }
  if (tag === 2) {
    const workchain = r.int8();
    const hash = r.bitsHex(256);
    return { kind: 'std', workchain, hash, raw: `${workchain}:${hash}` };
  }
  const len = r.uint(9);
  const workchain = r.uint(32);
  const hash = r.bitsHex(len);
  return { kind: 'var', workchain, hash, raw: `${workchain}:${hash}` };
}

/** خلية BOC (hex أو base64) -> { cells, root }. */
export function parseCellBoc(input) {
  const buf = typeof input === 'string'
    ? (/^[0-9a-fA-F]+$/.test(input) && input.length % 2 === 0 ? Buffer.from(input, 'hex') : Buffer.from(input, 'base64'))
    : input;
  const { cells, roots } = parseBoc(buf);
  if (!roots.length) throw new Error('boc: مفيش خلية جذر');
  const root = cells[roots[0]];
  // عدد البتات: parseBoc بيقرا d2 كعدد أنصاف بايتات (d2/2 = عدد البايتات)،
  // فالبتات = d2 * 4. بنقصّها لو أكتر من اللي في البافر.
  const bitLen = Math.min(root.d2 * 4, root.data.length * 8);
  return { buf, cells, root, bitLen };
}

/**
 * تخزين jetton master (TEP-74):
 *   total_supply:Coins  mintable:Bool  admin_address:MsgAddress
 *   jetton_content:^Cell  jetton_wallet_code:^Cell
 * بعض التنفيذات بتحط حقول زيادة بعد الأدمن، فبنقرا اللي نعرفه وبنسيب الباقي.
 */
export function decodeMasterStorage(input) {
  const { root, bitLen } = parseCellBoc(input);
  const r = new Bits(root.data, bitLen);
  const lenBits = r.uint(4);
  const totalSupply = r.big(lenBits);
  const mintable = r.bit() === 1;
  let admin = { kind: 'absent' };
  if (r.left() >= 2) {
    try {
      admin = readAddress(r);
    } catch {
      admin = { kind: 'unknown', reason: 'bits' };
    }
  }
  return {
    totalSupply,
    mintable,
    admin,
    bitsUsed: r.pos,
    bitsTotal: bitLen,
    refs: root.refs ?? [],
    cells: root.cells,
  };
}

/** خلية الـget-method اللي فيها admin_address -> عنوان مفكوك ببتاته. */
export function decodeAddressCell(input) {
  const { root, bitLen } = parseCellBoc(input);
  const r = new Bits(root.data, bitLen);
  const admin = readAddress(r);
  return { ...admin, bitsUsed: r.pos, bitsTotal: bitLen };
}

/**
 * نفس الخلية بشكل toncenter (object.data.b64 + len + refs) عشان الكود القديم
 * اللي بيفكّ المحتوى وكود المحفظة يشتغل على خلية جاية من tonapi كمان.
 */
export function toncenterCellFromBoc(input) {
  const { buf, cells, root } = parseCellBoc(input);
  const index = cells.indexOf(root);
  const build = (i) => {
    const c = cells[i];
    return {
      data: { b64: Buffer.from(c.data).toString('base64'), len: c.d2 * 4 },
      special: Boolean(c.exotic),
      refs: (c.refs ?? []).map(build),
    };
  };
  return ['cell', { bytes: Buffer.from(buf).toString('base64'), object: build(index) }];
}

export { parseBoc };
