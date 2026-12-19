// Small fetch wrapper with retries and polite spacing between calls to the
// same public endpoint. Public TON APIs rate-limit hard, so every failure is
// reported to the caller instead of being hidden.

const lastCallAt = new Map();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Retry-After ممكن يكون ثواني أو تاريخ. بيرجع مللي ثانية أو null. */
function retryAfterMs(value) {
  if (!value) return null;
  const secs = Number(value);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, at - Date.now());
}

/** باكأوف أسّي مع jitter — عشان كل العملاء ميرجعوش في نفس اللحظة. */
function backoffMs(attempt, base = 600, cap = 8000) {
  const raw = Math.min(cap, base * 2 ** attempt);
  return Math.round(raw * (0.7 + Math.random() * 0.6));
}

export async function getJson(url, opts = {}) {
  return request(url, { method: 'GET', ...opts });
}

export async function postJson(url, body, opts = {}) {
  return request(url, {
    method: 'POST',
    body: JSON.stringify(body ?? {}),
    ...opts,
  });
}

/**
 * opts: { method, body, headers, gapMs, retries, timeoutMs, hostKey }
 * Returns parsed JSON. Throws Error with a human message on failure.
 */
async function request(url, opts = {}) {
  const {
    method = 'GET',
    body,
    headers = {},
    gapMs = 0,
    retries = 2,
    timeoutMs = 20000,
    hostKey = new URL(url).host,
  } = opts;

  let attempt = 0;
  let lastError = null;

  while (attempt <= retries) {
    const last = lastCallAt.get(hostKey) ?? 0;
    const wait = last + gapMs - Date.now();
    if (wait > 0) await sleep(wait);
    lastCallAt.set(hostKey, Date.now());

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method,
        body,
        headers: { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
        signal: controller.signal,
      });
      const text = await res.text();

      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`HTTP ${res.status} من ${hostKey}${res.status === 429 ? ' (rate limit)' : ''}`);
        // 429 معناها إننا طلبنا كتير، مش إن العقد مقروء غلط. بنحترم Retry-After لو جه.
        lastError.rateLimited = res.status === 429;
        lastError.status = res.status;
        attempt += 1;
        if (attempt > retries) break;
        const wait = retryAfterMs(res.headers.get('retry-after')) ?? backoffMs(attempt);
        await sleep(Math.min(20000, wait));
        continue;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} من ${hostKey}: ${text.slice(0, 200)}`);
      }
      try {
        return JSON.parse(text);
      } catch {
        throw new Error(`رد مش JSON من ${hostKey}: ${text.slice(0, 120)}`);
      }
    } catch (err) {
      if (err.name === 'AbortError') {
        lastError = new Error(`انتهى وقت الاتصال بـ ${hostKey}`);
      } else if (String(err.message || '').startsWith('HTTP') || String(err.message || '').includes('JSON')) {
        throw err;
      } else {
        lastError = new Error(`مشكلة شبكة مع ${hostKey}: ${err.message}`);
      }
      attempt += 1;
      if (attempt > retries) break;
      await sleep(1000 * attempt);
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError ?? new Error(`فشل الاتصال بـ ${hostKey}`);
}
