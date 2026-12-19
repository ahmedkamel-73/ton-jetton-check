// اختبارات منطق الفرق بين سطور السجل — بدون شبكة.
// التشغيل: npm test

import test from 'node:test';
import assert from 'node:assert/strict';

import { diffEntries, upsertEntry, allEvents, buildEntry } from '../src/history.js';

const base = {
  date: '2026-12-18',
  admin: '0:6440fe3c69410383963945173c4b11479bf0b9b4d7090e58777bda581c2f9998',
  master_code_hash: '18d5b6e780ff0bb451254c2c760d09d6e485638cd1407abb97078752c3c1c9ee',
  wallet_code_hash: '8f452d7a4dfd74066b682365177259ed05734435be76b5fd4bd5d8af2b7c3d68',
  total_supply: '1000000',
  decimals: 6,
  metadata_kind: 'onchain',
  metadata_uri: null,
  top10_share_pct: 80.4,
  holders_count: 1000,
  verification: 'موثقة عند الفهرس (whitelist)',
};

const next = (over = {}) => ({ ...base, date: '2026-12-19', ...over });

test('مفيش تغيير = مفيش أحداث', () => {
  assert.deepEqual(diffEntries(base, next()), []);
});

test('أول سطر في السجل مبيعملش أحداث', () => {
  assert.deepEqual(diffEntries(null, base), []);
});

test('الأدمن بقى فاضي', () => {
  const ev = diffEntries(base, next({ admin: 'none' }));
  assert.equal(ev.length, 1);
  assert.equal(ev[0].key, 'admin_emptied');
  assert.match(ev[0].text, /الأدمن بقى فاضي/);
  assert.match(ev[0].text, /2026-12-19/);
});

test('الأدمن رجع بعد ما كان فاضي', () => {
  const ev = diffEntries({ ...base, admin: 'none' }, next());
  assert.equal(ev[0].key, 'admin_restored');
  assert.match(ev[0].text, /الأدمن رجع/);
});

test('الأدمن اتغير لعنوان تاني', () => {
  const other = '0:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const ev = diffEntries(base, next({ admin: other }));
  assert.equal(ev[0].key, 'admin_changed');
  assert.match(ev[0].text, /الأدمن اتغير/);
});

test('بصمة كود العقد اتغيرت', () => {
  const ev = diffEntries(base, next({ master_code_hash: 'f'.repeat(64) }));
  assert.equal(ev.length, 1);
  assert.equal(ev[0].key, 'master_code_changed');
  assert.match(ev[0].text, /بصمة كود العقد اتغيرت/);
});

test('بصمة كود المحفظة اتغيرت', () => {
  const ev = diffEntries(base, next({ wallet_code_hash: 'e'.repeat(64) }));
  assert.equal(ev[0].key, 'wallet_code_changed');
  assert.match(ev[0].text, /بصمة كود محفظة العملة اتغيرت/);
});

test('المعروض زاد بنسبة', () => {
  const ev = diffEntries(base, next({ total_supply: '1120000' }));
  assert.equal(ev.length, 1);
  assert.equal(ev[0].key, 'supply_up');
  assert.match(ev[0].text, /المعروض زاد 12\.00%/);
});

test('المعروض قل بنسبة', () => {
  const ev = diffEntries(base, next({ total_supply: '900000' }));
  assert.equal(ev[0].key, 'supply_down');
  assert.match(ev[0].text, /المعروض قل 10\.00%/);
});

test('عدد الخانات العشرية اتغير', () => {
  const ev = diffEntries(base, next({ decimals: 9 }));
  assert.equal(ev[0].key, 'decimals_changed');
  assert.match(ev[0].text, /الخانات العشرية/);
});

test('الميتاداتا بقت على لينك بره', () => {
  const ev = diffEntries(base, next({ metadata_kind: 'offchain', metadata_uri: 'https://x/y.json' }));
  assert.equal(ev[0].key, 'metadata_offchain');
  assert.match(ev[0].text, /لينك بره/);
});

test('الميتاداتا رجعت على الأونشين', () => {
  const ev = diffEntries({ ...base, metadata_kind: 'offchain' }, next({ metadata_kind: 'onchain' }));
  assert.equal(ev[0].key, 'metadata_onchain');
});

test('لينك الميتاداتا اتغير', () => {
  const ev = diffEntries(
    { ...base, metadata_kind: 'offchain', metadata_uri: 'https://a/1.json' },
    next({ metadata_kind: 'offchain', metadata_uri: 'https://a/2.json' }),
  );
  assert.equal(ev[0].key, 'metadata_uri_changed');
  assert.match(ev[0].text, /لينك الميتاداتا اتغير/);
});

test('حالة التوثيق اتغيرت', () => {
  const ev = diffEntries(base, next({ verification: 'معلّمة في البلاك ليست عند الفهرس' }));
  assert.equal(ev[0].key, 'verification_changed');
});

test('تركيز الحيازة: تغيير صغير مبيعملش حدث', () => {
  assert.deepEqual(diffEntries(base, next({ top10_share_pct: 80.6 })), []);
});

test('تركيز الحيازة: تغيير كبير بيعمل حدث', () => {
  const ev = diffEntries(base, next({ top10_share_pct: 82.1 }));
  assert.equal(ev[0].key, 'top10_share_changed');
  assert.match(ev[0].text, /أكبر 10 حاملين/);
});

test('القراءة اللي فشلت مش تغيير', () => {
  const ev = diffEntries(base, next({ admin: null, total_supply: null, metadata_kind: 'unknown', top10_share_pct: null }));
  assert.deepEqual(ev, [], 'مفيش حدث من قيمة مش مقروءة');
});

test('القراءة اللي رجعت بعد ما كانت ناقصة مفيش حدث منها', () => {
  const ev = diffEntries({ ...base, admin: null }, next());
  assert.deepEqual(ev, []);
});

test('أكتر من تغيير في نفس اليوم', () => {
  const ev = diffEntries(base, next({ admin: 'none', total_supply: '500000' }));
  assert.equal(ev.length, 2);
  assert.deepEqual(
    ev.map((e) => e.key).sort(),
    ['admin_emptied', 'supply_down'],
  );
});

test('نفس اليوم بيتستبدل ومبيتكررش', () => {
  const h1 = upsertEntry({ entries: [] }, { ...base, date: '2026-12-18' });
  const h2 = upsertEntry(h1.history, { ...base, date: '2026-12-18', total_supply: '2000000' });
  assert.equal(h2.history.entries.length, 1);
  assert.equal(h2.history.entries[0].total_supply, '2000000');
  assert.equal(h2.previous, null, 'مفيش يوم قبله');
});

test('نفس اليوم بنفس البيانات مبيغيرش وقت القراءة', () => {
  const first = { ...base, date: '2026-12-18', captured_at: '2026-12-18T03:17:00.000Z' };
  const h1 = upsertEntry({ entries: [] }, first);
  const second = { ...base, date: '2026-12-18', captured_at: '2026-12-18T09:45:00.000Z' };
  const h2 = upsertEntry(h1.history, second);
  assert.equal(h2.history.entries[0].captured_at, '2026-12-18T03:17:00.000Z');
  assert.equal(JSON.stringify(h1.history.entries), JSON.stringify(h2.history.entries));
});

test('نفس اليوم ببيانات مختلفة بيحدث وقت القراءة', () => {
  const first = { ...base, date: '2026-12-18', captured_at: '2026-12-18T03:17:00.000Z' };
  const h1 = upsertEntry({ entries: [] }, first);
  const h2 = upsertEntry(h1.history, { ...first, total_supply: '2000000', captured_at: '2026-12-18T09:45:00.000Z' });
  assert.equal(h2.history.entries[0].captured_at, '2026-12-18T09:45:00.000Z');
  assert.equal(h2.history.entries[0].total_supply, '2000000');
});

test('الاستبدال في نفس اليوم بيقارن باليوم اللي قبله', () => {
  const h1 = upsertEntry({ entries: [] }, { ...base, date: '2026-12-17' });
  const h2 = upsertEntry(h1.history, { ...base, date: '2026-12-18' });
  const h3 = upsertEntry(h2.history, { ...base, date: '2026-12-18', admin: 'none' });
  assert.equal(h3.history.entries.length, 2);
  assert.equal(h3.previous.date, '2026-12-17');
  const ev = diffEntries(h3.previous, h3.history.entries[1]);
  assert.equal(ev[0].key, 'admin_emptied');
});

test('allEvents بيرجع الأحداث مرتبة عبر السجل', () => {
  const history = {
    entries: [
      { ...base, date: '2026-12-17' },
      { ...base, date: '2026-12-18', admin: 'none' },
      { ...base, date: '2026-12-19', admin: 'none', total_supply: '2000000' },
    ],
  };
  const ev = allEvents(history);
  assert.equal(ev.length, 2);
  assert.deepEqual(ev.map((e) => e.date), ['2026-12-18', '2026-12-19']);
});

test('buildEntry بياخد القيم من نتيجة الفحص', () => {
  const result = {
    address: { friendly: 'EQtest', raw: '0:aa' },
    token: { name: 'Test', symbol: 'TST', decimals: 9 },
    chain: {
      totalSupply: 1000000000n,
      decimals: 9,
      mintable: true,
      admin: { kind: 'none' },
      contentKind: 'offchain',
      contentUri: 'https://example/x.json',
    },
    walletCode: { kind: 'library', hash: 'a'.repeat(64), verified: true },
    walletImpl: { name: 'impl' },
    minterCodeHash: 'b'.repeat(64),
    minterImpl: { name: 'minter' },
    holders: { top1: 10, top10: 40, count: 123 },
    flags: [
      { key: 'holders', status: 'info', summary: 'x' },
      { key: 'verified', status: 'info', summary: 'موثقة' },
    ],
  };
  const e = buildEntry(result, new Date('2026-12-19T10:00:00Z'));
  assert.equal(e.admin, 'none');
  assert.equal(e.total_supply, '1000000000');
  assert.equal(e.metadata_kind, 'offchain');
  assert.equal(e.metadata_uri, 'https://example/x.json');
  assert.equal(e.top10_share_pct, 40);
  assert.equal(e.wallet_code_hash, 'a'.repeat(64));
  assert.equal(e.master_code_hash, 'b'.repeat(64));
  assert.equal(e.verification, 'موثقة');
});
