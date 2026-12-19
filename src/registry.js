// Reads the implementation registry (data/implementations.json).
// Imported rather than read from disk so the same code runs on Node and on
// Cloudflare Workers.

import registry from '../data/implementations.json' with { type: 'json' };

export function loadRegistry() {
  return registry;
}

export function walletEntry(reg, hash) {
  if (!hash) return null;
  return reg?.wallet_codes?.[hash] ?? null;
}

export function minterEntry(reg, hash) {
  if (!hash) return null;
  return reg?.minter_codes?.[hash] ?? null;
}
