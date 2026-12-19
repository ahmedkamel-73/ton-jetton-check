// تخزين على Cloudflare KV — للنسخة اللي شغالة كـWorker.
// نفس الشكل اللي بيستهلكه الـhandler، عشان الكود يبقى واحد في المكانين.

export function langFromTelegram(from) {
  const code = String(from?.language_code ?? '').toLowerCase();
  return code.startsWith('ar') ? 'ar' : 'en';
}

export function createKvStore(kv) {
  const getTracked = async () => {
    const raw = await kv.get('tracked');
    if (!raw) return [];
    try {
      const list = JSON.parse(raw);
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  };

  return {
    async getLang(userId, from) {
      const saved = await kv.get(`lang:${userId}`);
      return saved === 'ar' || saved === 'en' ? saved : langFromTelegram(from);
    },
    async setLang(userId, lang) {
      await kv.put(`lang:${userId}`, lang);
    },
    async bumpRate(userId, bucket, limit) {
      const key = `rate:${userId}:${bucket}`;
      const current = Number((await kv.get(key)) ?? 0);
      if (current >= limit) return { allowed: false, count: current };
      await kv.put(key, String(current + 1), { expirationTtl: 7200 });
      return { allowed: true, count: current + 1 };
    },
    async listTracked() {
      return getTracked();
    },
    async addTracked(friendly) {
      const list = await getTracked();
      if (!list.includes(friendly)) list.push(friendly);
      await kv.put('tracked', JSON.stringify(list));
      return list;
    },
    async removeTracked(friendly) {
      const list = await getTracked();
      const next = list.filter((a) => a !== friendly);
      await kv.put('tracked', JSON.stringify(next));
      return next.length !== list.length;
    },
    async getCache(key) {
      const raw = await kv.get(`cache:${key}`);
      if (!raw) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    },
    async setCache(key, value, ttlSeconds) {
      await kv.put(`cache:${key}`, JSON.stringify(value), { expirationTtl: ttlSeconds });
    },
    async loadHistory(key) {
      const raw = await kv.get(`hist:${key}`);
      if (!raw) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    },
    async saveHistory(key, value) {
      await kv.put(`hist:${key}`, JSON.stringify(value));
    },
  };
}
