// قراءة العقد من الأونشين بطريقتين مستقلتين:
//   1) الـget-method نفسها — الستاك بيتفكّ عندنا، والخلية اللي فيها الأدمن
//      بنقرا بتاتها بنفسنا (مش بنصدّق شكل JSON ولا تمثيل العقدة).
//   2) data cell بتاع الماستر — بنفكّ تخطيط التخزين بنفسنا.
// الاتنين من الأونشين. لو اختلفوا في حقل، بنقول إنهم اختلفوا بدل ما نختار
// واحد ونسكت. الفهرس (toncenter v3) بيتقرا كدليل إضافي لما الاتنين ميقدروش.

import { getJson } from './http.js';
import { runGetMethod } from './toncenter.js';
import { decodeMasterStorage, decodeAddressCell } from './storage.js';
import { stackNum, decodeMsgAddress } from './decode.js';
import { t } from './i18n.js';

const BASE = process.env.TONAPI_BASE || 'https://tonapi.io/v2';
const KEY = process.env.TONAPI_API_KEY || '';
const GAP_MS = 1250;

function headers() {
  return KEY ? { authorization: `Bearer ${KEY}` } : {};
}

function toBig(v) {
  if (v === null || v === undefined) return null;
  const s = String(v);
  if (s.startsWith('-0x') || s.startsWith('-0X')) return -BigInt(s.slice(3));
  if (s.startsWith('0x') || s.startsWith('0X')) return BigInt(s);
  return BigInt(s);
}

/** الـget-method من tonapi: الستاك بييجي بأنواع (num/cell/null) مش بشكل مزيّن. */
async function methodViaTonapi(raw) {
  const data = await getJson(`${BASE}/blockchain/accounts/${encodeURIComponent(raw)}/methods/get_jetton_data`, {
    headers: headers(),
    gapMs: GAP_MS,
    hostKey: 'tonapi',
  });
  if (!Array.isArray(data?.stack) || data.stack.length < 5) throw new Error('tonapi: ستاك ناقص');

  const [s0, s1, s2, s3, s4] = data.stack;
  const num = (item) => {
    if (!item || item.type !== 'num') return null;
    try {
      return toBig(item.num);
    } catch {
      return null;
    }
  };

  let admin = { kind: 'unknown' };
  if (s2?.type === 'null') admin = { kind: 'none' };
  else if (s2?.type === 'cell' || s2?.type === 'slice') {
    try {
      admin = decodeAddressCell(s2.cell);
    } catch (err) {
      admin = { kind: 'unknown', reason: err.message };
    }
  }

  return {
    source: 'tonapi',
    totalSupply: num(s0),
    mintableRaw: num(s1),
    admin,
    contentCell: s3?.cell ?? null,
    walletCodeCell: s4?.cell ?? null,
  };
}

/** الـget-method من toncenter: الستاك بأزواج [نوع، قيمة]. */
async function methodViaToncenter(raw) {
  const res = await runGetMethod(raw, 'get_jetton_data', []);
  if (res.exitCode !== 0) throw new Error(t('cli.error_bad_jetton', { code: res.exitCode }));
  if (res.stack.length < 5) throw new Error(t('cli.error_short_stack'));
  const admin = decodeMsgAddress(res.stack[2]);
  return {
    source: 'toncenter',
    totalSupply: (() => {
      try {
        return stackNum(res.stack[0]);
      } catch {
        return null;
      }
    })(),
    mintableRaw: (() => {
      try {
        return stackNum(res.stack[1]);
      } catch {
        return null;
      }
    })(),
    admin,
    rawStack: res.stack,
  };
}

/** data cell بتاع الماستر — tonapi الأول، وبعده toncenter v3. */
async function readStorage(raw) {
  try {
    const acc = await getJson(`${BASE}/blockchain/accounts/${encodeURIComponent(raw)}`, {
      headers: headers(),
      gapMs: GAP_MS,
      hostKey: 'tonapi',
    });
    if (acc?.data) return decodeMasterStorage(acc.data);
  } catch {
    /* بنجرّب اللي بعده */
  }
  const v3 = await getJson(
    `https://toncenter.com/api/v3/accountStates?address=${encodeURIComponent(raw)}&include_boc=true${process.env.TONCENTER_API_KEY ? `&api_key=${process.env.TONCENTER_API_KEY}` : ''}`,
    { gapMs: GAP_MS, hostKey: 'toncenter' },
  );
  const dataBoc = v3?.accounts?.[0]?.data_boc;
  if (!dataBoc) throw new Error('مفيش data_boc');
  return decodeMasterStorage(dataBoc);
}

/**
 * بيقرا العقد ويطلّع حقيقة واحدة لكل حقل، مع تسجيل أي اختلاف بين القراءتين.
 * بيرجع: { totalSupply, mintable, admin, contentCell, walletCodeCell, source,
 *          storage, method, disagreements }
 */
export async function readChain(raw, notes = []) {
  const disagreements = [];

  let method = null;
  for (const attempt of [methodViaTonapi, methodViaToncenter]) {
    try {
      method = await attempt(raw);
      break;
    } catch (err) {
      notes.push(t('notes.method_read_failed', { message: err.message }));
    }
  }

  let storage = null;
  try {
    storage = await readStorage(raw);
  } catch (err) {
    notes.push(t('notes.storage_read_failed', { message: err.message }));
  }

  // المعروض: التخزين هو الحالة الخام، فهو الأول. الـget-method بيحسب نفس الرقم.
  let totalSupply = null;
  if (storage) totalSupply = storage.totalSupply;
  else if (method?.totalSupply !== null && method?.totalSupply !== undefined) totalSupply = method.totalSupply;
  if (storage && method?.totalSupply !== null && method?.totalSupply !== undefined
      && storage.totalSupply !== method.totalSupply) {
    disagreements.push({
      field: 'total_supply',
      storage: storage.totalSupply.toString(),
      method: method.totalSupply.toString(),
    });
    notes.push(t('notes.supply_mismatch', { storage: storage.totalSupply.toString(), method: method.totalSupply.toString() }));
  }

  // فلاج السك: الـget-method هو اللي العقد بيعلن بيه، والتخزين بيخزّنه.
  // لو اختلفوا، مفيش إجابة واحدة — بنسيبها null (مش معروف) وبنسجّل التعارض.
  const methodMintable = method?.mintableRaw === null || method?.mintableRaw === undefined
    ? null
    : method.mintableRaw === -1n || method.mintableRaw > 0n;
  let mintable = methodMintable;
  if (storage && methodMintable !== null && storage.mintable !== methodMintable) {
    disagreements.push({ field: 'mintable', storage: String(storage.mintable), method: String(methodMintable) });
    notes.push(t('notes.mintable_mismatch', { storage: String(storage.mintable), method: String(methodMintable) }));
    mintable = null;
  } else if (mintable === null && storage) {
    mintable = storage.mintable;
  }

  // الأدمن: خلية الـget-method هي المصدر الأول (دي القيمة اللي العقد بيعلنها).
  let admin = method?.admin ?? { kind: 'unknown' };
  if (admin.kind !== 'std') {
    const fromStorage = storage?.admin;
    if (fromStorage?.kind === 'std') {
      if (admin.kind === 'none') {
        disagreements.push({ field: 'admin', storage: fromStorage.raw, method: 'none' });
        notes.push(t('notes.admin_mismatch', { storage: fromStorage.raw }));
      }
      admin = fromStorage;
    }
  }

  return {
    totalSupply,
    mintable,
    admin,
    contentCell: method?.contentCell ?? null,
    walletCodeCell: method?.walletCodeCell ?? null,
    methodStack: method?.rawStack ?? null,
    source: method?.source ?? null,
    storage,
    method,
    disagreements,
  };
}
