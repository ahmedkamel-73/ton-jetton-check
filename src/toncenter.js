// toncenter.com HTTP API v2 — reads get-methods straight off the chain.
// No API key needed; without one the public endpoint allows ~1 request/second,
// so we keep a gap between calls.

import { getJson, postJson } from './http.js';

const BASE = process.env.TONCENTER_BASE || 'https://toncenter.com/api/v2';
const KEY = process.env.TONCENTER_API_KEY || '';
const GAP_MS = KEY ? 120 : 1100;

function withKey(url) {
  if (!KEY) return url;
  return `${url}${url.includes('?') ? '&' : '?'}api_key=${encodeURIComponent(KEY)}`;
}

export function hasKey() {
  return Boolean(KEY);
}

/** Runs a get-method. Returns { exitCode, stack } (stack items as returned). */
export async function runGetMethod(addressRaw, method, stack = []) {
  const url = withKey(`${BASE}/runGetMethod`);
  const data = await postJson(
    url,
    { address: addressRaw, method, stack },
    { gapMs: GAP_MS, hostKey: 'toncenter' },
  );
  if (!data || data.ok !== true) {
    const msg = data?.error || data?.result?.error || 'رد غير متوقع';
    throw new Error(`toncenter رفض الطلب (${method}): ${msg}`);
  }
  return { exitCode: data.result.exit_code, stack: data.result.stack ?? [] };
}

export async function getAccountState(addressRaw) {
  const url = withKey(`${BASE}/getAddressInformation?address=${encodeURIComponent(addressRaw)}`);
  return getJson(url, { gapMs: GAP_MS, hostKey: 'toncenter' });
}
