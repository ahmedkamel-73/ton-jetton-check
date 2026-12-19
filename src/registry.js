// Reads the code registries (data/implementations.json, data/known-codes.json).

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = join(HERE, '..', 'data');

function load(file, fallback) {
  try {
    return JSON.parse(readFileSync(join(DATA, file), 'utf8'));
  } catch {
    return fallback;
  }
}

export function loadRegistry() {
  return load('implementations.json', { wallet_codes: {}, minter_codes: {} });
}

export function loadKnownCodes() {
  return load('known-codes.json', { wallet_codes: {} });
}

export function walletEntry(registry, hash) {
  if (!hash) return null;
  return registry?.wallet_codes?.[hash] ?? null;
}

export function minterEntry(registry, hash) {
  if (!hash) return null;
  return registry?.minter_codes?.[hash] ?? null;
}
