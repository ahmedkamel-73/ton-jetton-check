// عميل بسيط لـTelegram Bot API.
// التوكن بيتبني في الـURL بس — ومش بيظهر في أي رسالة خطأ ولا لوج.

const DEFAULT_BASE = 'https://api.telegram.org';

function redact(text, token) {
  if (!token) return text;
  return String(text).split(token).join('<token>');
}

export function createTelegram({ token, baseUrl = DEFAULT_BASE, timeoutMs = 65000 } = {}) {
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not set');

  const api = (method) => `${baseUrl}/bot${token}/${method}`;

  async function call(method, payload, timeout = timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const res = await fetch(api(method), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload ?? {}),
        signal: controller.signal,
      });
      const text = await res.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(redact(`${method}: non-JSON response (${res.status})`, token));
      }
      if (!data.ok) {
        const desc = data.description ?? `HTTP ${res.status}`;
        throw new Error(redact(`${method}: ${desc}`, token));
      }
      return data.result;
    } catch (err) {
      if (err.name === 'AbortError') throw new Error(`${method}: timed out`);
      throw new Error(redact(err.message, token));
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async getUpdates(offset, longPollSeconds = 30) {
      const result = await call(
        'getUpdates',
        { offset, timeout: longPollSeconds, allowed_updates: ['message', 'edited_message'] },
        (longPollSeconds + 15) * 1000,
      );
      return Array.isArray(result) ? result : [];
    },
    async sendMessage(chatId, text) {
      return call('sendMessage', {
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
        link_preview_options: { is_disabled: true },
      });
    },
    async deleteWebhook() {
      return call('deleteWebhook', { drop_pending_updates: false });
    },
  };
}
