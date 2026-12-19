#!/usr/bin/env node
// تشغيل البوت محليًا بـlong polling — قبل أي نشر.
//
//   TELEGRAM_BOT_TOKEN=... node local/poll.js
//
// التوكن من البيئة بس. مبيتطبعش ولا بيتكتب في أي ملف.

import { createTelegram } from '../src/bot/telegram.js';
import { createFileStore } from '../src/bot/store-file.js';
import { createHandler } from '../src/bot/handler.js';
import { inspect } from '../src/inspect.js';
import { HISTORY_DIR } from '../src/history.js';
import { join } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';

const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) {
  console.error('حط التوكن في TELEGRAM_BOT_TOKEN (مش في الكود ولا في ملف).');
  process.exit(1);
}

const baseUrl = process.env.BOT_API_BASE || 'https://api.telegram.org';
const statePath = process.env.BOT_STATE || join(process.cwd(), 'data', 'bot', 'state.json');
const historyDir = process.env.BOT_HISTORY_DIR || HISTORY_DIR;
const limit = Number(process.env.RATE_LIMIT_PER_HOUR || 10);
const once = process.env.POLL_ONCE === '1';

const telegram = createTelegram({ token, baseUrl });
const store = createFileStore({ statePath, historyDir });
const handle = createHandler({ store, inspectFn: inspect, limit });

// الـoffset بيتحفظ عشان لو البوت وقف ورجع ميعالجش نفس الرسالة تاني
// (وإلا الرد يتبعت مرتين لنفس الشخص).
const offsetPath = process.env.BOT_OFFSET_FILE || join(statePath, '..', 'offset');
let offset = 0;
try {
  offset = Number(readFileSync(offsetPath, 'utf8')) || 0;
} catch {
  offset = 0;
}
function saveOffset(value) {
  try {
    writeFileSync(offsetPath, String(value));
  } catch {
    // مش مشكلة تكسر البوت: worst case بيعيد قراءة تحديث واحد بعد restart
  }
}
let running = true;
const attempts = new Map();

process.on('SIGINT', () => {
  running = false;
});
process.on('SIGTERM', () => {
  running = false;
});

console.log('البوت شغال بـlong polling. سيب الرسايل تيجي، وCtrl+C عشان تقف. (التوكن مش بيظهر هنا)');

async function dispatch(update) {
  const incoming = update?.message?.text ?? update?.edited_message?.text ?? '';
  if (incoming) console.log(`  ← ${incoming.replace(/\n/g, ' ⏎ ').slice(0, 200)}`);
  const replies = await handle(update);
  for (const reply of replies) {
    await telegram.sendMessage(reply.chatId, reply.text);
    console.log(`  ↳ ${reply.text.replace(/\n/g, ' ⏎ ')}`);
  }
  return replies.length;
}

while (running) {
  let updates = [];
  try {
    updates = await telegram.getUpdates(offset, once ? 0 : 25);
  } catch (err) {
    console.error(`getUpdates فشلت: ${err.message}`);
    if (once) process.exit(1);
    await new Promise((r) => setTimeout(r, 3000));
    continue;
  }

  for (const update of updates) {
    // الـoffset بيتقدم بعد ما الرد يتبعت، مش قبله: لو الإرسال فشل (الشبكة قطعت
    // أو العملية اتقتلت) الرسالة تفضل في تليجرام وتتحاول تاني، بدل ما تضيع.
    // التكرار ممكن يحصل لو العملية ماتت بعد الإرسال وقبل الحفظ — وده أرحم من الصمت.
    try {
      const sent = await dispatch(update);
      offset = update.update_id + 1;
      saveOffset(offset);
      attempts.delete(update.update_id);
      console.log(`update ${update.update_id} → ${sent} رسالة`);
    } catch (err) {
      const tries = (attempts.get(update.update_id) ?? 0) + 1;
      attempts.set(update.update_id, tries);
      console.error(`update ${update.update_id} فشل (محاولة ${tries}): ${err.message}`);
      if (tries < 3) break; // ارجع حاول من نفس الـoffset
      // 3 محاولات فشلت: بنعدّيه عشان البوت ميقفش على رسالة واحدة
      offset = update.update_id + 1;
      saveOffset(offset);
      attempts.delete(update.update_id);
    }
  }

  if (once) break;
  if (!updates.length) await new Promise((r) => setTimeout(r, 500));
}

console.log('وقفت.');
