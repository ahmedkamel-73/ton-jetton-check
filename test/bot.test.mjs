// اختبارات منطق البوت — بدون شبكة وبدون تليجرام.
// التشغيل: npm test

import test from 'node:test';
import assert from 'node:assert/strict';

import { createHandler, runDailySnapshot } from '../src/bot/handler.js';
import { shortReport, fullReportChunks } from '../src/bot/format.js';
import { setLang } from '../src/i18n.js';

const USDT = 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';

const cache = new Map();

function fakeStore(initial = {}) {
  const state = { langs: {}, tracked: [], histories: {}, rates: {}, ...initial };
  return {
    state,
    async getLang(userId, from) {
      return state.langs[userId] ?? (String(from?.language_code ?? '').startsWith('ar') ? 'ar' : 'en');
    },
    async setLang(userId, lang) {
      state.langs[userId] = lang;
    },
    async bumpRate(userId, bucket, limit) {
      const key = `${userId}:${bucket}`;
      const cur = state.rates[key] ?? 0;
      if (cur >= limit) return { allowed: false, count: cur };
      state.rates[key] = cur + 1;
      return { allowed: true, count: cur + 1 };
    },
    async listTracked() {
      return state.tracked;
    },
    async addTracked(a) {
      if (!state.tracked.includes(a)) state.tracked.push(a);
      return state.tracked;
    },
    async removeTracked(a) {
      const before = state.tracked.length;
      state.tracked = state.tracked.filter((x) => x !== a);
      return state.tracked.length !== before;
    },
    async getCache(key) {
      return cache.get(key) ?? null;
    },
    async setCache(key, value) {
      cache.set(key, value);
    },
    async loadHistory(key) {
      return state.histories[key] ?? null;
    },
    async saveHistory(key, value) {
      state.histories[key] = value;
    },
  };
}

function fakeFlags() {
  const mk = (n, key, status, summary, answer = summary) => ({
    n,
    key,
    question: `q-${key}`,
    status,
    answer,
    summary,
    evidence: [{ text: `evidence-${key}`, source: 'src' }],
  });
  return [
    mk(1, 'admin', 'yes', 'فيه أدمن'),
    mk(2, 'mint', 'yes', 'أيوه'),
    mk(3, 'freeze', 'yes', 'أيوه'),
    mk(4, 'forcemove', 'yes', 'أيوه'),
    mk(5, 'metadata', 'yes', 'أيوه'),
    mk(6, 'upgrade', 'yes', 'أيوه'),
    mk(7, 'cap', 'no', 'مفيش سقف'),
    mk(8, 'pause', 'yes', 'أيوه'),
    mk(9, 'holders', 'info', 'أكبر 10: 80.41%'),
    mk(10, 'liquidity', 'info', '$10.64M'),
    mk(11, 'lplock', 'unknown', 'مش معروف من الأونشين'),
    mk(12, 'verified', 'info', 'موثقة'),
  ];
}

function fakeResult() {
  return {
    address: { friendly: USDT, raw: '0:b113a994b5024a16719f69139328eb759596c38a25f59028b146fecdc3621dfe', workchain: 0 },
    token: { name: 'Tether USD', symbol: 'USD₮', decimals: 6 },
    chain: {
      totalSupply: 1429976002510000n,
      decimals: 6,
      mintable: true,
      admin: { kind: 'std', raw: '0:6440fe3c69410383963945173c4b11479bf0b9b4d7090e58777bda581c2f9998' },
      contentKind: 'onchain',
      contentUri: null,
    },
    walletCode: { kind: 'library', hash: '8f452d7a4dfd74066b682365177259ed05734435be76b5fd4bd5d8af2b7c3d68', verified: true },
    walletImpl: { id: 'tether-stablecoin-wallet', source: 'https://example/x.fc' },
    minterCodeHash: '18d5b6e780ff0bb451254c2c760d09d6e485638cd1407abb97078752c3c1c9ea',
    minterVerified: true,
    minterImpl: { id: 'tether-stablecoin-minter', source: 'https://example/y.fc' },
    flags: fakeFlags(),
    notes: [],
    meta: { fetchedAt: new Date('2026-12-19T09:00:00Z') },
  };
}

const update = (text, { userId = 1, lang = 'ar', chatId = 1 } = {}) => ({
  update_id: 1,
  message: { message_id: 1, chat: { id: chatId }, from: { id: userId, language_code: lang }, text },
});

function makeHandler(overrides = {}) {
  cache.clear();
  const store = overrides.store ?? fakeStore();
  const calls = [];
  const inspectFn = overrides.inspectFn ?? (async () => fakeResult());
  const handle = createHandler({
    store,
    inspectFn: async (...args) => {
      calls.push(args);
      return inspectFn(...args);
    },
    now: () => new Date('2026-12-19T09:00:00Z'),
    limit: overrides.limit ?? 10,
  });
  return { handle, store, calls };
}

test('عنوان لوحده بيرجع التقرير القصير', async () => {
  const { handle } = makeHandler();
  const replies = await handle(update(USDT));
  assert.equal(replies.length, 1);
  const text = replies[0].text;
  assert.match(text, /USD₮/);
  // الشكل الجديد: التحكم ورصيدك والمعروض في الأول، والباقي مش مقروء في سطر واحد
  assert.match(text, /التحكم: /);
  assert.match(text, /رصيدك: /);
  assert.match(text, /المعروض: /);
  assert.ok(text.length < 1200, 'الرسالة القصيرة لازم تتقري على الموبايل');
  assert.doesNotMatch(text, /نصيحة|اشتري|بيع/);
});

test('مفيش مفتاح ترجمة بيتسرب للتقرير (زي bot.list_sep)', async () => {
  for (const lang of ['ar', 'en']) {
    setLang(lang);
    const text = shortReport(fakeResult());
    assert.doesNotMatch(text, /\b(bot|flag|event|impl)\.[a-z_]+/i, `مفتاح ترجمة ظاهر في نص ${lang}`);
  }
});

test('التقرير القصير بيحط اللي مش مقروء في سطر واحد، وبعدد الأسباب مش السطور', async () => {
  setLang('ar');
  const text = shortReport(fakeResult());
  const notReadLines = text.split('\n').filter((l) => l.includes('مش مقروءة') || l.includes('مش مقروءين') || l.includes('مش مقروء'));
  assert.equal(notReadLines.length, 1, text);
  assert.match(notReadLines[0], /حاجات مش مقروءة|حاجتين|حاجة واحدة/);
});

test('عنوان غلط بيرجع رسالة ثابتة ومش بيعيد نص المستخدم', async () => {
  const { handle } = makeHandler();
  const bad = 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDx';
  const replies = await handle(update(`/check ${bad}`));
  assert.equal(replies.length, 1);
  assert.match(replies[0].text, /مش عنوان TON صالح/);
  assert.ok(!replies[0].text.includes(bad), 'ممنوع نعيد نص المستخدم');
});

test('نص عشوائي مش عنوان ومش أمر -> مساعدة', async () => {
  const { handle, calls } = makeHandler();
  const replies = await handle(update('hello there <b>world</b>'));
  assert.match(replies[0].text, /ابعتلي عنوان/);
  assert.equal(calls.length, 0, 'مفيش قراءة من الشبكة');
});

test('/start و /help بيرجعوا المساعدة', async () => {
  const { handle } = makeHandler();
  for (const cmd of ['/start', '/help']) {
    const replies = await handle(update(cmd));
    assert.match(replies[0].text, /\/history/);
  }
});

test('اللغة بتتحدد من تليجرام: عربي لمستخدم عربي، وإنجليزي لغيره', async () => {
  const { handle } = makeHandler();
  const ar = await handle(update(USDT, { userId: 2, lang: 'ar-EG' }));
  assert.match(ar[0].text, /الأدمن/);
  const en = await handle(update(USDT, { userId: 3, lang: 'en-US' }));
  assert.match(en[0].text, /Admin/);
});

test('/lang en بيغير اللغة للمستخدم ده', async () => {
  const { handle, store } = makeHandler();
  await handle(update('/lang en', { userId: 5, lang: 'ar' }));
  assert.equal(store.state.langs['5'], 'en');
  const replies = await handle(update(USDT, { userId: 5, lang: 'ar' }));
  assert.match(replies[0].text, /Admin/);
});

test('حد المعدل بيقفل بعد العدد المسموح', async () => {
  const { handle } = makeHandler({ limit: 2 });
  const a = await handle(update(USDT, { userId: 9 }));
  const b = await handle(update(USDT, { userId: 9 }));
  const c = await handle(update(USDT, { userId: 9 }));
  assert.match(a[0].text, /USD₮/);
  assert.match(b[0].text, /USD₮/);
  assert.match(c[0].text, /حد 2 فحص/);
});

test('حد المعدل لكل مستخدم على حدة', async () => {
  const { handle } = makeHandler({ limit: 1 });
  await handle(update(USDT, { userId: 11 }));
  const other = await handle(update(USDT, { userId: 12 }));
  assert.match(other[0].text, /USD₮/);
});

test('/track بيضيف للمتابعة وبيسجل سطر النهارده', async () => {
  const { handle, store } = makeHandler();
  const replies = await handle(update(`/track ${USDT}`, { userId: 20 }));
  assert.match(replies[0].text, /بيتابع يوميًا/);
  assert.deepEqual(store.state.tracked, [USDT]);
  const keys = Object.keys(store.state.histories);
  assert.equal(keys.length, 1);
  assert.equal(store.state.histories[keys[0]].entries[0].date, '2026-12-19');
});

test('/track مرتين مبيضيفش مرتين ومبيضاعفش السطر', async () => {
  const { handle, store } = makeHandler();
  await handle(update(`/track ${USDT}`, { userId: 21 }));
  await handle(update(`/track ${USDT}`, { userId: 21 }));
  assert.equal(store.state.tracked.length, 1);
  const h = Object.values(store.state.histories)[0];
  assert.equal(h.entries.length, 1);
});

test('/untrack بيشيل', async () => {
  const { handle, store } = makeHandler();
  await handle(update(`/track ${USDT}`, { userId: 22 }));
  const replies = await handle(update(`/untrack ${USDT}`, { userId: 22 }));
  assert.match(replies[0].text, /اتشال/);
  assert.deepEqual(store.state.tracked, []);
});

test('/history بدون سجل بيقول مفيش سجل', async () => {
  const { handle } = makeHandler();
  const replies = await handle(update(`/history ${USDT}`, { userId: 23 }));
  assert.match(replies[0].text, /مفيش سجل/);
});

test('/history بعد /track بيرجع خط زمني', async () => {
  const { handle } = makeHandler();
  await handle(update(`/track ${USDT}`, { userId: 24 }));
  const replies = await handle(update(`/history ${USDT}`, { userId: 24 }));
  assert.match(replies[0].text, /الخط الزمني/);
  assert.match(replies[0].text, /2026-12-19/);
});

function longResult() {
  const r = fakeResult();
  r.flags = r.flags.map((f) => ({
    ...f,
    evidence: Array.from({ length: 8 }, (_, i) => ({
      text: `${f.key} evidence line ${i} — `.repeat(4) + 'x'.repeat(120),
      source: 'test source',
    })),
  }));
  return r;
}

test('/full بيقسم التقرير لرسايل تحت حد تليجرام', async () => {
  const { handle } = makeHandler({ inspectFn: async () => longResult() });
  const replies = await handle(update(`/full ${USDT}`, { userId: 25 }));
  assert.ok(replies.length >= 2, 'التقرير الكامل لازم يتقسم');
  for (const r of replies) assert.ok(r.text.length <= 4000, `رسالة طويلة: ${r.text.length}`);
  assert.match(replies[0].text, /\(1\/\d+\)/);
});

test('الفحص فشل -> الرسالة بتقول السبب من غير stack', async () => {
  const err = new Error('HTTP 429 من toncenter (rate limit)');
  err.stack = 'Error: x\n    at inspect (file:///bundle/index.js:1:1)';
  const { handle } = makeHandler({ inspectFn: async () => { throw err; } });
  const replies = await handle(update(USDT, { userId: 26 }));
  const text = replies[0].text;
  assert.match(text, /مقدرتش أقرا العقد/);
  // السبب لازم يظهر: المشكلة في الشبكة مش في العقد
  assert.match(text, /429/);
  // ومفيش مسارات داخلية ولا stack
  assert.ok(!text.includes('bundle/index.js'));
  assert.ok(!text.includes('    at '));
});

test('أمر مش معروف بيرجع مساعدة ومش بيعيد النص', async () => {
  const { handle } = makeHandler();
  const replies = await handle(update('/blah something'));
  assert.match(replies[0].text, /ابعتلي عنوان/);
  assert.ok(!replies[0].text.includes('blah'));
});

test('رسالة من غير نص (صورة مثلاً) بتتجاهل', async () => {
  const { handle } = makeHandler();
  const replies = await handle({ update_id: 2, message: { chat: { id: 1 }, from: { id: 1 }, photo: [] } });
  assert.deepEqual(replies, []);
});

test('التحديث اليومي بيسجل سطر لكل عملة متتبعة', async () => {
  const store = fakeStore({ tracked: [USDT] });
  const report = await runDailySnapshot({
    store,
    inspectFn: async () => fakeResult(),
    now: () => new Date('2026-12-20T03:17:00Z'),
  });
  assert.equal(report.tracked, 1);
  assert.equal(report.updated, 1);
  const h = Object.values(store.state.histories)[0];
  assert.equal(h.entries.length, 1);
  assert.equal(h.entries[0].date, '2026-12-20');
});

test('التحديث اليومي: قراءة فاشلة مفيش سطر ومفيش حدث', async () => {
  const store = fakeStore({ tracked: [USDT] });
  const report = await runDailySnapshot({
    store,
    inspectFn: async () => { throw new Error('down'); },
    now: () => new Date('2026-12-20T03:17:00Z'),
  });
  assert.equal(report.updated, 0);
  assert.equal(report.events.length, 0);
  assert.deepEqual(store.state.histories, {});
});

test('نفس العنوان مرتين -> قراءة واحدة، والتاني من الكاش', async () => {
  const { handle, calls } = makeHandler();
  await handle(update(USDT, { userId: 41 }));
  await handle(update(USDT, { userId: 41 }));
  assert.equal(calls.length, 1, 'القراءة التانية المفروض تيجي من الكاش');
});

test('429 من الشبكة -> رسالة بتقول طلبات كتير، مش «مقدرتش أقرا العقد»', async () => {
  const err = new Error('HTTP 429 من toncenter (rate limit)');
  err.rateLimited = true;
  const { handle } = makeHandler({ inspectFn: async () => { throw err; } });
  const replies = await handle(update(USDT, { userId: 42 }));
  assert.match(replies[0].text, /429/);
  assert.match(replies[0].text, /طلبات كتير/);
  assert.doesNotMatch(replies[0].text, /مقدرتش أقرا العقد/);
});

test('admin_address رجع list فاضي -> مش معروف، ومش «مفيش أدمن»', async () => {
  const { decodeMsgAddress } = await import('../src/decode.js');
  const admin = decodeMsgAddress(['list', { '@type': 'tvm.list', elements: [] }]);
  assert.equal(admin.kind, 'unknown');

  const { buildFlags } = await import('../src/checks.js');
  setLang('ar');
  const r = fakeResult();
  r.chain.admin = admin;
  const flags = buildFlags({
    chain: r.chain,
    walletCode: r.walletCode,
    walletImpl: r.walletImpl,
    minterCodeHash: r.minterCodeHash,
    minterImpl: r.minterImpl,
    indexer: null,
    market: null,
  });
  const adminFlag = flags.find((f) => f.key === 'admin');
  assert.equal(adminFlag.status, 'unknown');
  assert.ok(!adminFlag.summary.includes('مفيش أدمن'));
  // والفلاجات اللي بتعتمد عليه كلها مش معروفة
  for (const k of ['mint', 'freeze', 'forcemove', 'upgrade']) {
    assert.equal(flags.find((f) => f.key === k).status, 'unknown', k);
  }
});

test('admin مش مفهوم -> مفيش سطر «admin_address فاضي»، ودليل الفهرس مكتوب بمصدره الصح', async () => {
  const { decodeMsgAddress } = await import('../src/decode.js');
  const { buildFlags, sources } = await import('../src/checks.js');
  setLang('ar');
  const admin = decodeMsgAddress(['list', { '@type': 'tvm.list', elements: [] }]);
  const r = fakeResult();
  r.chain.admin = admin;
  r.chain.mintable = false; // الفلاج اتقرا (0) لكن الأدمن مش مفهوم
  r.chain.adminIndexed = '0:3b40181e5ce42575c8ab0757d660bafc49117edd956966589854d716a7e866ab';
  const flags = buildFlags({
    chain: r.chain,
    walletCode: r.walletCode,
    walletImpl: r.walletImpl,
    minterCodeHash: r.minterCodeHash,
    minterImpl: r.minterImpl,
    indexer: null,
    market: null,
  });
  const mint = flags.find((f) => f.key === 'mint');
  assert.equal(mint.status, 'unknown');
  // القراءة المش مفهومة متتحولش لادعاء إن الأدمن فاضي (addr_none)
  for (const ev of mint.evidence) {
    assert.doesNotMatch(ev.text, /addr_none|فاضي/, ev.text);
  }
  // وقراءة فهرس v3 لازم تتقال عليها إنها فهرس v3، مش tonapi
  const indexed = flags
    .flatMap((f) => f.evidence ?? [])
    .filter((ev) => ev.text.includes('toncenter v3'));
  assert.ok(indexed.length > 0);
  for (const ev of indexed) assert.equal(ev.source, sources().INDEXER_V3);
});

test('الأدمن مش موجود + كود مفيهوش رجوع -> السطر بيقول إن ده نهائي، كحقيقة عن الكود', async () => {
  setLang('ar');
  const r = fakeResult();
  const adminFlag = r.flags.find((f) => f.key === 'admin');
  adminFlag.status = 'no';
  adminFlag.summary = 'لأ — مفيش أدمن';
  const withCode = shortReport({ ...r, minterImpl: { id: 'acton-jetton-v2-1-minter', admin_irreversible: true } });
  assert.match(withCode, /مفيهوش طريق لإرجاع أدمن/);
  // من غير الخاصية: مفيش ادعاء
  const without = shortReport({ ...r, minterImpl: { id: 'acton-jetton-v2-1-minter' } });
  assert.doesNotMatch(without, /مفيهوش طريق/);
});

test('حاملين من غير رصيد -> مفيش نسبة، ومفيش crash (Cannot convert undefined to a BigInt)', async () => {
  const { buildFlags } = await import('../src/checks.js');
  setLang('ar');
  const r = fakeResult();
  const flags = buildFlags({
    chain: r.chain,
    walletCode: r.walletCode,
    walletImpl: r.walletImpl,
    minterCodeHash: r.minterCodeHash,
    minterImpl: r.minterImpl,
    // الشكل اللي كسر الرسالة الحقيقية: عناصر من غير balance
    indexer: { holders: [{ owner: { address: '0:aa' } }, { owner: { address: '0:bb' }, balance: null }] },
    market: null,
  });
  const holdersFlag = flags.find((f) => f.key === 'holders');
  assert.equal(holdersFlag.status, 'unknown');
  assert.doesNotMatch(holdersFlag.summary, /%/);
});
