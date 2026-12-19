// TON address helpers: user-friendly (base64) <-> raw (workchain:hash).
// No dependencies.
import { t } from './i18n.js';

const CRC16_TABLE = (() => {
  const t = new Uint16Array(256);
  for (let i = 0; i < 256; i++) {
    let crc = i << 8;
    for (let j = 0; j < 8; j++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
    t[i] = crc;
  }
  return t;
})();

export function crc16(buf) {
  let crc = 0;
  for (const b of buf) {
    crc = ((crc << 8) & 0xffff) ^ CRC16_TABLE[((crc >> 8) ^ b) & 0xff];
  }
  return crc;
}

/**
 * Accepts "0:<64 hex>", "-1:<64 hex>", or a 48-char user-friendly address
 * (EQ…/UQ…/kQ…/0Q…). Returns { workchain, hash, raw, friendly }.
 */
export function parseAddress(input) {
  const s = String(input ?? '').trim();
  if (!s) throw new Error(t('errors.address_empty'));

  const rawMatch = s.match(/^(-?\d+):([0-9a-fA-F]{64})$/);
  if (rawMatch) {
    const workchain = Number(rawMatch[1]);
    const hash = Buffer.from(rawMatch[2], 'hex');
    return finish(workchain, hash);
  }

  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  if (!/^[A-Za-z0-9+/]{48}$/.test(b64)) {
    throw new Error(t('errors.address_shape'));
  }
  const buf = Buffer.from(b64, 'base64');
  if (buf.length !== 36) throw new Error(t('errors.address_len'));
  const expected = buf.readUInt16BE(34);
  if (crc16(buf.subarray(0, 34)) !== expected) {
    throw new Error(t('errors.address_crc'));
  }
  const workchain = buf.readInt8(1);
  const hash = Buffer.from(buf.subarray(2, 34));
  return finish(workchain, hash);
}

function finish(workchain, hash) {
  return {
    workchain,
    hash,
    raw: `${workchain}:${hash.toString('hex')}`,
    friendly: toFriendly(workchain, hash, true),
    nonBounceable: toFriendly(workchain, hash, false),
  };
}

export function toFriendly(workchain, hash, bounceable = true) {
  const buf = Buffer.alloc(36);
  buf[0] = bounceable ? 0x11 : 0x51;
  buf.writeInt8(workchain, 1);
  hash.copy(buf, 2);
  buf.writeUInt16BE(crc16(buf.subarray(0, 34)), 34);
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
}

export function shortAddress(raw, head = 6, tail = 6) {
  if (!raw) return '';
  const [wc, hash = ''] = String(raw).split(':');
  if (hash.length <= head + tail) return raw;
  return `${wc}:${hash.slice(0, head)}…${hash.slice(-tail)}`;
}
