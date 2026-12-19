// تخزين محلي على الملفات — للتشغيل بـlong polling على جهازك.
// السجل بيتكتب في نفس data/history اللي الـCLI بيستخدمها، فالاتنين بيشوفوا نفس الخط الزمني.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

function readJson(path, fallback) {
  try {
    if (!existsSync(path)) return fallback;
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

export function langFromTelegram(from) {
  const code = String(from?.language_code ?? '').toLowerCase();
  return code.startsWith('ar') ? 'ar' : 'en';
}

export function createFileStore({ statePath, historyDir }) {
  const load = () => readJson(statePath, { langs: {}, rates: {}, tracked: [] });
  const save = (s) => writeJson(statePath, s);

  return {
    async getLang(userId, from) {
      const s = load();
      return s.langs?.[userId] ?? langFromTelegram(from);
    },
    async setLang(userId, lang) {
      const s = load();
      s.langs = s.langs ?? {};
      s.langs[userId] = lang;
      save(s);
    },
    async bumpRate(userId, bucket, limit) {
      const s = load();
      s.rates = s.rates ?? {};
      const key = `${userId}:${bucket}`;
      const current = Number(s.rates[key] ?? 0);
      if (current >= limit) return { allowed: false, count: current };
      s.rates[key] = current + 1;
      // ننضف المفاتيح القديمة عشان الملف ميكبرش
      for (const k of Object.keys(s.rates)) {
        const b = k.split(':')[1];
        if (b && b < bucket) delete s.rates[k];
      }
      save(s);
      return { allowed: true, count: current + 1 };
    },
    async listTracked() {
      return load().tracked ?? [];
    },
    async addTracked(friendly) {
      const s = load();
      s.tracked = s.tracked ?? [];
      if (!s.tracked.includes(friendly)) s.tracked.push(friendly);
      save(s);
      return s.tracked;
    },
    async removeTracked(friendly) {
      const s = load();
      s.tracked = s.tracked ?? [];
      const before = s.tracked.length;
      s.tracked = s.tracked.filter((a) => a !== friendly);
      save(s);
      return s.tracked.length !== before;
    },
    async getCache(key) {
      const s = load();
      const hit = s.cache?.[key];
      if (!hit || hit.exp < Date.now()) return null;
      return hit.v ?? null;
    },
    async setCache(key, value, ttlSeconds) {
      const s = load();
      s.cache = s.cache ?? {};
      const now = Date.now();
      for (const k of Object.keys(s.cache)) if (s.cache[k].exp < now) delete s.cache[k];
      s.cache[key] = { v: value, exp: now + ttlSeconds * 1000 };
      save(s);
    },
    async loadHistory(key) {
      return readJson(join(historyDir, `${key}.json`), null);
    },
    async saveHistory(key, value) {
      writeJson(join(historyDir, `${key}.json`), value);
    },
  };
}
