// اختبارات محلية بدون شبكة: العنوان والتنسيق وقارئ الـBOC.
// التشغيل: npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { parseAddress, toFriendly, crc16 } from '../src/address.js';
import { fmtInt, fmtUnits, fmtPct } from '../src/format.js';
import { bocRootHash, parseBoc, rootLibraryHash, isBoc } from '../src/boc.js';

const HERE = dirname(fileURLToPath(import.meta.url));

const USDT = 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';
const USDT_RAW = '0:b113a994b5024a16719f69139328eb759596c38a25f59028b146fecdc3621dfe';

test('يفك العنوان الودود ويرجع نفس الهاش', () => {
  const a = parseAddress(USDT);
  assert.equal(a.raw, USDT_RAW);
  assert.equal(a.workchain, 0);
});

test('يقبل العنوان الخام ويرجع نفس العنوان الودود', () => {
  const a = parseAddress(USDT_RAW);
  assert.equal(a.friendly, USDT);
});

test('العنوان غير القابل للرجوع (UQ) بيتفك صح', () => {
  const a = parseAddress(USDT);
  const uq = toFriendly(a.workchain, a.hash, false);
  assert.equal(parseAddress(uq).raw, USDT_RAW);
});

test('عنوان غلط بيترفض', () => {
  assert.throws(() => parseAddress('EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDx'));
  assert.throws(() => parseAddress('hello'));
  assert.throws(() => parseAddress(''));
});

test('crc16 على بايتات معروفة', () => {
  const buf = Buffer.from(USDT.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  assert.equal(crc16(buf.subarray(0, 34)), buf.readUInt16BE(34));
});

test('تنسيق الوحدات الصغرى', () => {
  assert.equal(fmtUnits(1429976002510000n, 6), '1,429,976,002.51');
  assert.equal(fmtUnits(1000000000n, 9), '1');
  assert.equal(fmtUnits(1500n, 3), '1.5');
});

test('تنسيق الأعداد والنسب', () => {
  assert.equal(fmtInt(3126289), '3,126,289');
  assert.equal(fmtPct(50n, 200n), '25.00%');
  assert.equal(fmtPct(1n, 3n), '33.33%');
});

test('قارئ الـBOC بيطلع نفس هاش التنفيذ المرجعي', () => {
  const boc = readFileSync(join(HERE, 'fixtures', 'tep74-reference-wallet.boc'));
  assert.ok(isBoc(boc));
  assert.equal(
    bocRootHash(boc).toString('hex'),
    'a760d629d5343e76d045017d9dc216fc8a307a8377815feb2b0a5c490e733486',
  );
});

test('قارئ الـBOC بيتعامل مع مرجع مكتبة (library ref)', () => {
  // خلية مرجع مكتبة لعقد محفظة USD₮ على TON
  const hex = 'b5ee9c72010101010023000842028f452d7a4dfd74066b682365177259ed05734435be76b5fd4bd5d8af2b7c3d68';
  const buf = Buffer.from(hex, 'hex');
  assert.equal(
    rootLibraryHash(buf),
    '8f452d7a4dfd74066b682365177259ed05734435be76b5fd4bd5d8af2b7c3d68',
  );
});

test('قارئ الـBOC بيرفض المدخلات الغلط', () => {
  assert.throws(() => bocRootHash(Buffer.from('00010203', 'hex')));
  assert.throws(() => parseBoc(Buffer.from('b5ee9c72', 'hex')));
});
