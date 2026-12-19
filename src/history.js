// سجل تاريخي لكل عملة: سطر واحد في اليوم، والفرق بين النهارده وإمبارح بيتحول
// لحدث بالعربي. التخزين ملفات JSON عادية تقدر تتقرا من أي حاجة.
//
// قاعدة أساسية: القراءة اللي فشلت مش تغيير. لو قيمة مش مقروءة (null)، مفيش حدث.

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { t } from './i18n.js';

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(HERE, '..');
export const HISTORY_DIR = join(ROOT, 'data', 'history');
export const TRACKED_FILE = join(ROOT, 'data', 'tracked.json');

/** اسم الملف من العنوان: workchain-hash-hex — آمن على كل أنظمة الملفات. */
export function addressKey(address) {
  return `${address.workchain}-${address.hash.toString('hex')}`;
}

export function historyPath(address, dir = HISTORY_DIR) {
  return join(dir, `${addressKey(address)}.json`);
}

export function loadHistory(address, dir = HISTORY_DIR) {
  const p = historyPath(address, dir);
  if (!existsSync(p)) {
    return {
      address: address.friendly,
      raw: address.raw,
      entries: [],
    };
  }
  return JSON.parse(readFileSync(p, 'utf8'));
}

export function saveHistory(history, address, dir = HISTORY_DIR) {
  mkdirSync(dir, { recursive: true });
  const p = historyPath(address, dir);
  writeFileSync(p, `${JSON.stringify(history, null, 2)}\n`, 'utf8');
  return p;
}

export function listHistoryFiles(dir = HISTORY_DIR) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
}

export function loadTracked(file = TRACKED_FILE) {
  if (!existsSync(file)) return { addresses: [] };
  const data = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(data.addresses)) return { addresses: [] };
  return data;
}

export function saveTracked(data, file = TRACKED_FILE) {
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

/** يحوّل نتيجة الفحص لسطر يوم واحد. */
export function buildEntry(result, now = new Date()) {
  const { address, token, chain, walletCode, walletImpl, minterCodeHash, minterImpl, flags } = result;
  const holdersFlag = flags.find((f) => f.key === 'holders');
  const verifiedFlag = flags.find((f) => f.key === 'verified');

  // القيم اللي جاية من فهرس بتتخزن كأرقام في الـevidence؛ نستخرجها من الحالة.
  const holders = result.holders ?? null;

  return {
    date: localDate(now),
    captured_at: now.toISOString(),
    admin: chain.admin?.kind === 'std' ? chain.admin.raw : chain.admin?.kind === 'none' ? 'none' : null,
    master_code_hash: minterCodeHash ?? null,
    wallet_code_hash: walletCode?.hash ?? null,
    wallet_code_kind: walletCode?.kind ?? null,
    total_supply: chain.totalSupply?.toString() ?? null,
    decimals: token.decimals ?? null,
    metadata_kind: chain.contentKind ?? null,
    metadata_uri: chain.contentUri ?? null,
    top1_share_pct: holders?.top1 ?? null,
    top10_share_pct: holders?.top10 ?? null,
    holders_count: holders?.count ?? null,
    verification: verifiedFlag && verifiedFlag.status === 'info' ? verifiedFlag.summary : null,
    known_wallet_impl: walletImpl?.name ?? null,
    known_minter_impl: minterImpl?.name ?? null,
    token_name: token.name ?? null,
    token_symbol: token.symbol ?? null,
    note: holdersFlag?.status === 'unknown' ? 'بيانات الحاملين مش مقروءة في اليوم ده' : null,
  };
}

export function localDate(date = new Date(), timeZone = 'Africa/Cairo') {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/**
 * يضيف سطر اليوم أو يستبدله (نفس اليوم = سطر واحد بس).
 * لو السطر الجديد نفس البيانات القديمة بالظبط، بنحافظ على وقت القراءة القديم
 * عشان إعادة التشغيل في نفس اليوم ميتغيرش الملف من غير داعي.
 * بيرجع { history, previous } — previous هو سطر اليوم اللي قبله.
 */
export function upsertEntry(history, entry) {
  const entries = [...(history.entries ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  const idx = entries.findIndex((e) => e.date === entry.date);
  let previous;
  let nextEntry = entry;
  if (idx >= 0) {
    previous = idx > 0 ? entries[idx - 1] : null;
    if (sameIgnoringTime(entries[idx], entry)) {
      nextEntry = { ...entry, captured_at: entries[idx].captured_at };
    }
    entries[idx] = nextEntry;
  } else {
    previous = entries.length ? entries[entries.length - 1] : null;
    entries.push(entry);
  }
  entries.sort((a, b) => a.date.localeCompare(b.date));
  return { history: { ...history, entries }, previous };
}

function sameIgnoringTime(a, b) {
  const strip = (o) => {
    const { captured_at, ...rest } = o;
    return JSON.stringify(rest);
  };
  return strip(a) === strip(b);
}

const pct = (from, to) => {
  const a = BigInt(from);
  const b = BigInt(to);
  if (a === 0n) return null;
  const scaled = ((b - a) * 10000n) / a; // basis points
  return Number(scaled) / 100;
};

const short = (s, n = 10) => (s ? `${String(s).slice(0, n)}…` : s);

const HOLDER_EVENT_THRESHOLD_PP = 0.5;

/** الفرق بين سطرين -> أحداث من ملف اللغة. مفيش حدث من قيمة مش مقروءة. */
export function diffEntries(prev, curr) {
  if (!prev) return [];
  const events = [];
  const date = curr.date;
  const push = (key, params) => events.push({ date, key, text: t(`event.${key}`, { date, ...params }) });

  // الأدمن
  if (prev.admin !== null && curr.admin !== null && prev.admin !== curr.admin) {
    if (curr.admin === 'none') {
      push('admin_emptied');
    } else if (prev.admin === 'none') {
      push('admin_restored', { address: short(curr.admin, 12) });
    } else {
      push('admin_changed', { from: short(prev.admin, 12), to: short(curr.admin, 12) });
    }
  }

  // كود العقد
  if (prev.master_code_hash && curr.master_code_hash && prev.master_code_hash !== curr.master_code_hash) {
    push('master_code_changed', { from: short(prev.master_code_hash), to: short(curr.master_code_hash) });
  }

  // كود المحفظة
  if (prev.wallet_code_hash && curr.wallet_code_hash && prev.wallet_code_hash !== curr.wallet_code_hash) {
    push('wallet_code_changed', { from: short(prev.wallet_code_hash), to: short(curr.wallet_code_hash) });
  }

  // المعروض
  if (prev.total_supply && curr.total_supply && prev.total_supply !== curr.total_supply) {
    const change = pct(prev.total_supply, curr.total_supply);
    if (change === null) push('supply_from_zero');
    else if (change > 0) push('supply_up', { pct: change.toFixed(2) });
    else push('supply_down', { pct: Math.abs(change).toFixed(2) });
  }

  // عدد الخانات العشرية
  if (prev.decimals !== null && curr.decimals !== null && prev.decimals !== curr.decimals) {
    push('decimals_changed', { from: prev.decimals, to: curr.decimals });
  }

  // مكان الميتاداتا
  if (prev.metadata_kind && curr.metadata_kind && prev.metadata_kind !== curr.metadata_kind) {
    if (curr.metadata_kind === 'offchain') push('metadata_offchain');
    else if (curr.metadata_kind === 'onchain') push('metadata_onchain');
  }

  // لينك الميتاداتا
  if (prev.metadata_uri && curr.metadata_uri && prev.metadata_uri !== curr.metadata_uri) {
    push('metadata_uri_changed', { from: prev.metadata_uri, to: curr.metadata_uri });
  }

  // حالة التوثيق
  if (prev.verification && curr.verification && prev.verification !== curr.verification) {
    push('verification_changed', { from: prev.verification, to: curr.verification });
  }

  // تركيز الحيازة — بعتبة عشان ضجيج الفهرس اليومي ميبقاش حدث كل يوم
  if (prev.top10_share_pct !== null && curr.top10_share_pct !== null) {
    const before = Number(prev.top10_share_pct);
    const after = Number(curr.top10_share_pct);
    if (Math.abs(after - before) >= HOLDER_EVENT_THRESHOLD_PP) {
      push('top10_share_changed', {
        dir: t(after > before ? 'event.dir_up' : 'event.dir_down'),
        from: before.toFixed(2),
        to: after.toFixed(2),
      });
    }
  }

  return events;
}

/** كل الأحداث عبر السجل، من الأقدم للأحدث. */
export function allEvents(history) {
  const entries = [...(history.entries ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  const out = [];
  for (let i = 1; i < entries.length; i++) {
    out.push(...diffEntries(entries[i - 1], entries[i]));
  }
  return out;
}
