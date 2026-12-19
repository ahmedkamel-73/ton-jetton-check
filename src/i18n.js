// ملف اللغة: كل نص بيطلع للمستخدم بيتجاب من locales/<lang>.json.
// العربي هو الافتراضي. الإنجليزي ترجمة لنفس الوقائع، مش نسخة مخففة.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const LOCALES = join(HERE, '..', 'locales');

export const LANGUAGES = ['ar', 'en'];
export const DEFAULT_LANG = 'ar';

let current = null;
let catalog = null;

function load(lang) {
  return JSON.parse(readFileSync(join(LOCALES, `${lang}.json`), 'utf8'));
}

export function setLang(lang) {
  const l = String(lang ?? DEFAULT_LANG).trim().toLowerCase();
  if (!LANGUAGES.includes(l)) {
    throw new Error(`unsupported language / لغة غير مدعومة: ${lang} (available: ${LANGUAGES.join(', ')})`);
  }
  current = l;
  catalog = load(l);
  return current;
}

export function getLang() {
  if (!current) setLang(DEFAULT_LANG);
  return current;
}

function lookup(obj, path) {
  return path.split('.').reduce((acc, part) => (acc && typeof acc === 'object' ? acc[part] : undefined), obj);
}

/** t('flag.freeze.question') أو t('event.supply_up', { pct: '12.00' }) */
export function t(key, params) {
  if (!catalog) setLang(DEFAULT_LANG);
  let value = lookup(catalog, key);
  if (value === undefined) {
    // fallback للعربي لو المفتاح ناقص في اللغة التانية
    const ar = load(DEFAULT_LANG);
    value = lookup(ar, key);
  }
  if (value === undefined) return key;
  if (typeof value !== 'string') return value;
  if (!params) return value;
  return value.replace(/\{(\w+)\}/g, (m, name) => (params[name] !== undefined ? String(params[name]) : m));
}

/** نص من السجل (سجل التنفيذات) للتنفيذ المعروف. */
export function implText(id, field) {
  return t(`impl.${id}.${field}`);
}
