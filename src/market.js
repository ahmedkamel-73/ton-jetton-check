// DexScreener — public market data. This is neither the chain nor the jetton
// contract: it is a third-party index of DEX pools.

import { getJson } from './http.js';

export async function getPairs(addressFriendly) {
  const data = await getJson(
    `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(addressFriendly)}`,
    { gapMs: 400, hostKey: 'dexscreener' },
  );
  const pairs = Array.isArray(data?.pairs) ? data.pairs : [];
  return pairs.filter((p) => p.chainId === 'ton');
}
