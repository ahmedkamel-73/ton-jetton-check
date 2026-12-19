// منطق البوت: بياخد update من تليجرام ويرجع الرسايل اللي لازم تتبعت.
// مفيش شبكة هنا (غير الفحص نفسه)، ومفيش أي طباعة — عشان يتست من غير تليجرام.

import { parseAddress } from '../address.js';
import { setLang, t } from '../i18n.js';
import { addressKey } from '../history.js';
import { buildEntry, upsertEntry, diffEntries } from '../history.js';
import { shortReport, fullReportChunks, historyText, helpText } from './format.js';

const DEFAULT_LIMIT = 10;
const MAX_TRACKED = 50;
const CACHE_TTL_SECONDS = 300;

// ملاحظات آخر فحص — بتتقرا في وضع التشخيص (?debug=1) عشان نشوف سبب فشل
// الفهرس من غير ما نظهره للمستخدم.
let lastInspectNotes = [];
export function getLastInspectNotes() {
  return lastInspectNotes;
}

const ADDRESS_RE = /(?:EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}|-?\d+:[0-9a-fA-F]{64}/;

function hourBucket(date) {
  return date.toISOString().slice(0, 13); // YYYY-MM-DDTHH
}

function pickLang(store, userId, from) {
  const saved = store.getLangSync ? store.getLangSync(userId) : null;
  if (saved) return saved;
  const code = String(from?.language_code ?? '').toLowerCase();
  return code.startsWith('ar') ? 'ar' : 'en';
}

/**
 * store: { getLang, setLang, bumpRate, listTracked, addTracked, removeTracked,
 *          loadHistory, saveHistory }
 * inspectFn: (address, opts) => Promise<result>
 */
export function createHandler({ store, inspectFn, now = () => new Date(), limit = DEFAULT_LIMIT }) {
  // اللغة في i18n حالة عامة للموديول، وقراءة العقد بتستنى الشبكة في النص.
  // عشان كده التحديثات بتتنفذ واحد ورا التاني جوه نفس الـisolate: من غير كده
  // طلب إنجليزي ممكن يطلع بنصوص عربي من طلب تاني عدّى في نص القراءة.
  let queue = Promise.resolve();

  return function handleUpdate(update) {
    const run = queue.then(() => handle(update), () => handle(update));
    queue = run.then(
      () => {},
      () => {},
    );
    return run;
  };

  async function handle(update) {
    const msg = update?.message ?? update?.edited_message;
    if (!msg || typeof msg.text !== 'string') return [];

    const chatId = msg.chat?.id;
    const from = msg.from ?? {};
    const userId = String(from.id ?? chatId ?? 'unknown');
    if (chatId === undefined || chatId === null) return [];

    const lang = await store.getLang(userId, from);
    // من هنا لآخر التحديث كل النصوص بلغة المستخدم، بما فيها جوه inspectFn.
    setLang(lang);
    const text = msg.text.trim();

    const cmdMatch = text.match(/^\/([a-zA-Z_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/);
    const command = cmdMatch ? cmdMatch[1].toLowerCase() : null;
    const argText = (cmdMatch ? cmdMatch[2] ?? '' : text).trim();

    // الأوامر اللي مش محتاجة عنوان
    if (!command && !ADDRESS_RE.test(text)) {
      return [{ chatId, text: withLang(lang, () => helpText()) }];
    }

    if (command === 'start' || command === 'help') {
      return [{ chatId, text: withLang(lang, () => helpText()) }];
    }

    if (command === 'lang') {
      const wanted = argText.toLowerCase().slice(0, 2);
      if (wanted !== 'ar' && wanted !== 'en') {
        return [{ chatId, text: withLang(lang, () => t('bot.lang_usage')) }];
      }
      await store.setLang(userId, wanted);
      return [{ chatId, text: withLang(wanted, () => t('bot.lang_set')) }];
    }

    if (command && !['check', 'full', 'track', 'untrack', 'history'].includes(command)) {
      return [{ chatId, text: withLang(lang, () => helpText()) }];
    }

    // من هنا كله محتاج عنوان صالح
    if (!argText) return [{ chatId, text: withLang(lang, () => t('bot.need_address')) }];

    let address;
    try {
      address = parseAddress(argText.split(/\s+/)[0]);
    } catch {
      // ملاحظة: مبنعرضش نص المستخدم تاني — الرسالة ثابتة
      return [{ chatId, text: withLang(lang, () => t('bot.bad_address')) }];
    }

    const action = command ?? 'check';

    if (action === 'history') {
      const history = await store.loadHistory(addressKey(address));
      if (!history?.entries?.length) {
        return [{ chatId, text: withLang(lang, () => t('bot.unknown_addr')) }];
      }
      return [{ chatId, text: withLang(lang, () => historyText(history)) }];
    }

    if (action === 'untrack') {
      const removed = await store.removeTracked(address.friendly);
      return [{ chatId, text: withLang(lang, () => t(removed ? 'bot.untracked' : 'bot.not_tracked')) }];
    }

    // check / full / track بيعملوا قراءة من الشبكة -> حد المعدل
    const gate = await store.bumpRate(userId, hourBucket(now()), limit);
    if (!gate.allowed) {
      return [{ chatId, text: withLang(lang, () => t('bot.rate_limited', { limit })) }];
    }

    // نتيجة ناجحة بتتخزن دقايق: نفس العنوان مرتين ورا بعض ميكلفش طلب جديد،
    // والـ429 مبيوصلش لشخص سأل مرتين.
    const cacheKey = `${action}:${addressKey(address)}`;
    let result = store.getCache ? await store.getCache(cacheKey).catch(() => null) : null;

    if (!result) {
      try {
        // السيولة بتتقرا في /check كمان: "مش معروف" معناها إننا سألنا ومفيش إجابة،
        // مش إننا مخدناش نسأل. المصدر هنا DexScreener ومش بيتكلف مفتاح.
        result = await inspectFn(address.friendly, { holders: true, market: true });
        lastInspectNotes = result?.notes ?? [];
        if (store.setCache) await store.setCache(cacheKey, result, CACHE_TTL_SECONDS).catch(() => {});
      } catch (err) {
        // السبب الحقيقي بيتسجل في اللوجز وبيتبعت للمستخدم مختصر —
        // رسالة عامة بتخلي المشكلة تبان كأنها في العقد، وده مش صحيح.
        console.error(`inspect فشل: ${err?.stack ?? err}`);
        if (err?.rateLimited) {
          return [{ chatId, text: withLang(lang, () => t('bot.error_rate_limited')) }];
        }
        const reason = String(err?.message ?? err ?? '').slice(0, 160) || 'unknown';
        return [{ chatId, text: withLang(lang, () => t('bot.error_detail', { reason })) }];
      }
    }

    if (action === 'full') {
      return withLang(lang, () => fullReportChunks(result)).map((chunk) => ({ chatId, text: chunk }));
    }

    if (action === 'track') {
      const tracked = await store.listTracked();
      const already = tracked.includes(address.friendly);
      if (!already && tracked.length >= MAX_TRACKED) {
        return [{ chatId, text: withLang(lang, () => t('bot.rate_limited', { limit })) }];
      }
      if (!already) await store.addTracked(address.friendly);

      const entry = buildEntry(result, now());
      const history = (await store.loadHistory(addressKey(address))) ?? { address: address.friendly, raw: address.raw, entries: [] };
      const { history: next } = upsertEntry(history, entry);
      await store.saveHistory(addressKey(address), next);

      return [
        {
          chatId,
          text: withLang(lang, () =>
            already ? t('bot.already_tracked') : `${t('bot.tracked', { address: address.friendly })}\n${t('bot.track_ok_history')}`,
          ),
        },
      ];
    }

    return [{ chatId, text: withLang(lang, () => shortReport(result)) }];
  }
}

/**
 * بيحدد اللغة، بينفذ الدالة بشكل متزامن، وبيرجع النتيجة.
 * مهم: مفيش await جوه render — عشان طلبين بلغتين مختلفتين ميتلخبطوش.
 */
function withLang(lang, render) {
  setLang(lang);
  return render();
}

/** تحديث السجل اليومي لكل عملة متتبعة — بيستخدمه الـcron. */
export async function runDailySnapshot({ store, inspectFn, now = () => new Date() }) {
  const tracked = await store.listTracked();
  const date = now();
  const report = { date: date.toISOString().slice(0, 10), tracked: tracked.length, updated: 0, events: [] };

  for (const friendly of tracked) {
    let address;
    try {
      address = parseAddress(friendly);
    } catch {
      continue;
    }
    try {
      const result = await inspectFn(friendly, { holders: true, market: false });
      const entry = buildEntry(result, date);
      const history = (await store.loadHistory(addressKey(address))) ?? { address: friendly, raw: address.raw, entries: [] };
      const { history: next, previous } = upsertEntry(history, entry);
      const events = diffEntries(previous, entry);
      await store.saveHistory(addressKey(address), next);
      report.updated += 1;
      for (const e of events) report.events.push({ address: friendly, text: e.text });
    } catch {
      // قراءة فشلت = مفيش سطر النهارده، ومفيش حدث
    }
  }
  return report;
}
