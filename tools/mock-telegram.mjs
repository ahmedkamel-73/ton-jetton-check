// سيرفر تليجرام وهمي للتجربة المحلية: بيشتغل بنفس شكل Bot API اللي البوت
// بينده عليه (getUpdates / sendMessage)، عشان نشغّل الـlong polling الحقيقي
// من غير توكن حقيقي.
//
//   PORT=8787 UPDATE_FILE=/tmp/update.json OUT_FILE=/tmp/sent.jsonl \
//     node tools/mock-telegram.mjs

import { createServer } from 'node:http';
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';

const port = Number(process.env.PORT || 8787);
const updateFile = process.env.UPDATE_FILE;
const outFile = process.env.OUT_FILE;

const updates = updateFile ? JSON.parse(readFileSync(updateFile, 'utf8')) : [];
let served = false;
if (outFile) writeFileSync(outFile, '');

function body(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });
  });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  const method = url.pathname.split('/').pop();
  const payload = await body(req);

  const send = (obj) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(obj));
  };

  if (method === 'getUpdates') {
    if (!served) {
      served = true;
      return send({ ok: true, result: updates });
    }
    // long poll: نستنى شوية ونرجع فاضي
    await new Promise((r) => setTimeout(r, 1000));
    return send({ ok: true, result: [] });
  }

  if (method === 'sendMessage') {
    const record = { chat_id: payload.chat_id, text: payload.text };
    if (outFile) appendFileSync(outFile, `${JSON.stringify(record)}\n`);
    console.log(`[mock-telegram] sendMessage → chat ${payload.chat_id} (${String(payload.text).length} chars)`);
    return send({ ok: true, result: { message_id: Date.now() % 100000, chat: { id: payload.chat_id }, text: payload.text } });
  }

  res.writeHead(404, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ok: false, description: 'not found' }));
});

server.listen(port, '127.0.0.1', () => {
  console.log(`[mock-telegram] listening on 127.0.0.1:${port}, ${updates.length} update(s) queued`);
});
