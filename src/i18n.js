// ملف اللغة: كل نص بيطلع للمستخدم بيتجاب من locales/<lang>.json.
// العربي هو الافتراضي. الإنجليزي ترجمة لنفس الوقائع، مش نسخة مخففة.
//
// الملفات بتتقرا كـimport عشان الكود يشتغل زي ما هو على Node وعلى
// Cloudflare Workers (اللي مفيهاش نظام ملفات).

import arCatalog from '../locales/ar.json' with { type: 'json' };
import enCatalog from '../locales/en.json' with { type: 'json' };

export const LANGUAGES = ['ar', 'en'];
export const DEFAULT_LANG = 'ar';

const CATALOGS = { ar: arCatalog, en: enCatalog };

let current = null;

export function setLang(lang) {
  const l = String(lang ?? DEFAULT_LANG).trim().toLowerCase().slice(0, 2);
  if (!LANGUAGES.includes(l)) {
    throw new Error(`unsupported language / لغة غير مدعومة: ${lang} (available: ${LANGUAGES.join(', ')})`);
  }
  current = l;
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
  if (!current) setLang(DEFAULT_LANG);
  let value = lookup(CATALOGS[current], key);
  if (value === undefined) value = lookup(CATALOGS[DEFAULT_LANG], key);
  if (value === undefined) return key;
  if (typeof value !== 'string') return value;
  if (!params) return value;
  return value.replace(/\{(\w+)\}/g, (m, name) => (params[name] !== undefined ? String(params[name]) : m));
}

/** نص من سجل التنفيذات للتنفيذ المعروف. */
export function implText(id, field) {
  return t(`impl.${id}.${field}`);
}
