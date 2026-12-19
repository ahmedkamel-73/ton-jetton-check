// اختبارات ملفات اللغة — بدون شبكة.
// التشغيل: npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { setLang, t, getLang, LANGUAGES } from '../src/i18n.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const LOCALES = join(HERE, '..', 'locales');

function flatten(obj, prefix = '', out = []) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out);
    else out.push(key);
  }
  return out;
}

function catalog(lang) {
  return JSON.parse(readFileSync(join(LOCALES, `${lang}.json`), 'utf8'));
}

test('العربي والإنجليزي فيهم نفس المفاتيح بالظبط', () => {
  const ar = flatten(catalog('ar')).sort();
  const en = flatten(catalog('en')).sort();
  const missingInEn = ar.filter((k) => !en.includes(k));
  const missingInAr = en.filter((k) => !ar.includes(k));
  assert.deepEqual(missingInEn, [], `مفاتيح ناقصة في en: ${missingInEn.join(', ')}`);
  assert.deepEqual(missingInAr, [], `مفاتيح ناقصة في ar: ${missingInAr.join(', ')}`);
});

test('مفيش نص فاضي في أي لغة', () => {
  for (const lang of LANGUAGES) {
    const flat = flatten(catalog(lang));
    for (const key of flat) {
      const value = key.split('.').reduce((acc, p) => acc[p], catalog(lang));
      assert.ok(typeof value === 'string' || Array.isArray(value), `${lang}: ${key} مش نص`);
      if (typeof value === 'string') assert.ok(value.trim().length > 0, `${lang}: ${key} فاضي`);
    }
  }
});

test('العربي هو الافتراضي', () => {
  setLang(undefined);
  assert.equal(getLang(), 'ar');
  assert.equal(t('status.yes'), 'أيوه');
});

test('التبديل للإنجليزي بيغير النص وبيسيب نفس المفتاح', () => {
  setLang('en');
  assert.equal(t('status.yes'), 'Yes');
  assert.equal(t('status.unknown'), 'Not knowable from the chain');
  assert.match(t('flag.freeze.question'), /freeze/);
  setLang('ar');
});

test('عبارة «مش معروف من الأونشين» موجودة في العربي، والمعنى نفسه في الإنجليزي', () => {
  setLang('ar');
  assert.equal(t('status.unknown'), 'مش معروف من الأونشين');
  setLang('en');
  assert.equal(t('status.unknown'), 'Not knowable from the chain');
  setLang('ar');
});

test('الـplaceholders بتتستبدل', () => {
  setLang('en');
  assert.equal(t('event.supply_up', { date: '2026-12-19', pct: '12.00' }), '2026-12-19: supply increased 12.00%');
  setLang('ar');
  assert.equal(t('event.supply_up', { date: '2026-12-19', pct: '12.00' }), '2026-12-19: المعروض زاد 12.00%');
});

test('مفتاح ناقص بيرجع نفسه بدل ما يرمي', () => {
  setLang('en');
  assert.equal(t('nope.not.here'), 'nope.not.here');
  setLang('ar');
});

test('لغة غير مدعومة بترفض', () => {
  assert.throws(() => setLang('fr'));
  setLang('ar');
});

test('كل تنفيذ في السجل ليه اسم وشرح في اللغتين', () => {
  const registry = JSON.parse(readFileSync(join(HERE, '..', 'data', 'implementations.json'), 'utf8'));
  const ids = [
    ...Object.values(registry.wallet_codes).map((e) => e.id),
    ...Object.values(registry.minter_codes).map((e) => e.id),
  ];
  for (const lang of LANGUAGES) {
    setLang(lang);
    for (const id of ids) {
      assert.notEqual(t(`impl.${id}.name`), `impl.${id}.name`, `${lang}: اسم ناقص لـ ${id}`);
      assert.notEqual(t(`impl.${id}.verification`), `impl.${id}.verification`, `${lang}: توثيق ناقص لـ ${id}`);
    }
  }
  setLang('ar');
});
