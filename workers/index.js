// Cloudflare Worker: webhook لتليجرام + cron للسجل اليومي.
// التوكن والسر من الـsecrets، مش من الكود.

import { createKvStore } from '../src/bot/store-kv.js';
import { createHandler, runDailySnapshot, getLastInspectNotes } from '../src/bot/handler.js';
import { createTelegram } from '../src/bot/telegram.js';
import { inspect } from '../src/inspect.js';

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/') {
      return json({ ok: true, service: 'jetton-check bot' });
    }

    // من غير سر مفيش webhook خالص — أحسن من webhook مفتوح بالغلط.
    if (!env.WEBHOOK_SECRET) return new Response('WEBHOOK_SECRET not set', { status: 500 });

    // السر في المسار وفي الهيدر: الاتنين لازم يطابقوا اللي اتحط في setWebhook.
    if (url.pathname !== `/webhook/${env.WEBHOOK_SECRET}`) return new Response('not found', { status: 404 });
    if (request.method !== 'POST') return new Response('method not allowed', { status: 405 });
    const header = request.headers.get('x-telegram-bot-api-secret-token');
    if (header !== env.WEBHOOK_SECRET) return new Response('unauthorized', { status: 401 });

    let update;
    try {
      update = await request.json();
    } catch {
      return json({ ok: false, error: 'bad json' }, 400);
    }

    const store = createKvStore(env.JETTON_KV);
    const telegram = createTelegram({ token: env.TELEGRAM_BOT_TOKEN });
    const handle = createHandler({
      store,
      inspectFn: inspect,
      limit: Number(env.RATE_LIMIT_PER_HOUR || 10),
    });

    // تليجرام بيعيد المحاولة لو الرد اتأخر أو فشل. الرد الفاشل (الشخص قفل البوت،
    // أو chat_id غلط) مش مشكلة في الاستقبال، فبنرد 200 برضه بدل ما تتحول لحلقة إعادة.
    const replies = await handle(update);
    const debugNotes = getLastInspectNotes();
    let sent = 0;
    for (const reply of replies) {
      try {
        await telegram.sendMessage(reply.chatId, reply.text);
        sent += 1;
      } catch (err) {
        console.error(`sendMessage فشل (${reply.chatId}): ${err.message}`);
      }
    }
    // ?debug=1 (مع سر الـwebhook) بيرجع نص الرد نفسه — للتشخيص من غير ما
    // نبعت لحد. مش بيغيّر أي سلوك تاني.
    const debug = url.searchParams.get('debug') === '1';
    return json({
      ok: true,
      sent,
      replies: replies.length,
      ...(debug ? { texts: replies.map((r) => r.text), notes: debugNotes } : {}),
    });
  },

  async scheduled(event, env, ctx) {
    const store = createKvStore(env.JETTON_KV);
    const report = await runDailySnapshot({ store, inspectFn: inspect });
    console.log(`snapshot ${report.date}: ${report.updated}/${report.tracked} tokens, ${report.events.length} events`);
    return report;
  },
};
