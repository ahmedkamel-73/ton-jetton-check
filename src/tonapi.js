// tonapi.io — an indexer, not the chain. Used only for things the chain's
// get-methods cannot give us: decoded metadata, holder distribution, and the
// verification status. Everything taken from here is labelled as indexer data.

import { getJson } from './http.js';
import { t } from './i18n.js';

const BASE = process.env.TONAPI_BASE || 'https://tonapi.io/v2';
const KEY = process.env.TONAPI_API_KEY || '';
const GAP_MS = 1250;

function headers() {
  return KEY ? { authorization: `Bearer ${KEY}` } : {};
}

export async function getJettonInfo(addressFriendly) {
  return getJson(`${BASE}/jettons/${encodeURIComponent(addressFriendly)}`, {
    headers: headers(),
    gapMs: GAP_MS,
    hostKey: 'tonapi',
  });
}

export async function getHolders(addressFriendly, limit = 10) {
  return getJson(`${BASE}/jettons/${encodeURIComponent(addressFriendly)}/holders?limit=${limit}`, {
    headers: headers(),
    gapMs: GAP_MS,
    hostKey: 'tonapi',
  });
}

/** Resolves a 256-bit library hash to the code cell it points at. */
export async function getLibrary(hashHex) {
  const data = await getJson(`${BASE}/blockchain/libraries/${encodeURIComponent(hashHex)}`, {
    headers: headers(),
    gapMs: GAP_MS,
    hostKey: 'tonapi',
  });
  if (!data?.boc) throw new Error(t('errors.library_boc'));
  return Buffer.from(data.boc, 'hex');
}

/** The account's code cell, as a BOC. We hash it ourselves. */
export async function getAccountCode(addressFriendly) {
  const data = await getJson(`${BASE}/blockchain/accounts/${encodeURIComponent(addressFriendly)}`, {
    headers: headers(),
    gapMs: GAP_MS,
    hostKey: 'tonapi',
  });
  if (!data?.code) throw new Error(t('errors.library_boc'));
  return Buffer.from(data.code, 'hex');
}
