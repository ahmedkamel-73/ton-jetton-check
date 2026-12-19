// toncenter v3 — فهرس بيرجّع بيانات العملة (الاسم، الرمز، الخانات، الأدمن،
// بصمة الكود) ومحافظ الحاملين. بياخد نفس مفتاح toncenter.
//
// قاعدة المشروع: العقد هو المرجع في اللي هو بيعرفه. الملف ده بيتستخدم في
// الحاجات اللي العقد مش بيقولها، وكدليل مساعد لما العقد بيرجع شكل مش مفهوم.

import { getJson } from './http.js';

const BASE = process.env.TONCENTER3_BASE || 'https://toncenter.com/api/v3';
const KEY = process.env.TONCENTER_API_KEY || '';

function withKey(url) {
  if (!KEY) return url;
  return `${url}${url.includes('?') ? '&' : '?'}api_key=${encodeURIComponent(KEY)}`;
}

function hexFromBase64(b64) {
  if (!b64) return null;
  return Buffer.from(b64, 'base64').toString('hex');
}

/** بيانات الماستر من الفهرس. بترجع null لو مش موجود أو الطلب فشل. */
export async function getMasterIndexed(address) {
  const url = withKey(`${BASE}/jetton/masters?address=${encodeURIComponent(address)}&limit=1`);
  const data = await getJson(url, { hostKey: 'toncenter3' });
  const m = data?.jetton_masters?.[0];
  if (!m) return null;
  return {
    totalSupply: m.total_supply ?? null,
    mintable: typeof m.mintable === 'boolean' ? m.mintable : null,
    adminRaw: m.admin_address ?? null,
    codeHashHex: hexFromBase64(m.code_hash),
    walletCodeHashHex: hexFromBase64(m.jetton_wallet_code_hash),
    name: m.jetton_content?.name ?? null,
    symbol: m.jetton_content?.symbol ?? null,
    decimals: m.jetton_content?.decimals !== undefined ? Number(m.jetton_content.decimals) : null,
  };
}

/** محافظ العملة مرتبة بالرصيد — للحاملين. */
export async function getWalletsIndexed(address, limit = 10) {
  const url = withKey(
    `${BASE}/jetton/wallets?jetton_address=${encodeURIComponent(address)}&limit=${limit}&sort=desc&offset=0`,
  );
  const data = await getJson(url, { hostKey: 'toncenter3' });
  const list = data?.jetton_wallets ?? [];
  return list.map((w) => ({ owner: w.owner ?? null, balance: w.balance ?? null }));
}
