// Number formatting. Western digits with thousands separators, as used in
// Egyptian business writing.

export function fmtInt(value) {
  const s = String(value);
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** BigInt base units -> human string with the token's decimals. */
export function fmtUnits(value, decimals = 9, maxFrac = 4) {
  const neg = value < 0n;
  let v = neg ? -value : value;
  const d = Number(decimals) || 0;
  const s = v.toString().padStart(d + 1, '0');
  const whole = s.slice(0, s.length - d);
  let frac = d > 0 ? s.slice(s.length - d).replace(/0+$/, '') : '';
  if (frac.length > maxFrac) frac = frac.slice(0, maxFrac);
  const out = frac ? `${fmtInt(whole)}.${frac}` : fmtInt(whole);
  return neg ? `-${out}` : out;
}

/** part/total as a percentage with `digits` decimals, BigInt safe. */
export function fmtPct(part, total, digits = 2) {
  if (!total || total <= 0n) return '—';
  const scale = 10n ** BigInt(digits + 2);
  const pct = (part * 100n * scale) / total;
  const s = pct.toString().padStart(digits + 3, '0');
  return `${s.slice(0, s.length - digits - 2)}.${s.slice(s.length - digits - 2, s.length - 2)}%`;
}

/** نفس النسبة بس كرقم (للـJSON والسجل) — من غير علامة %. */
export function fmtPctNum(part, total, digits = 2) {
  if (!total || total <= 0n) return null;
  const scale = 10n ** BigInt(digits + 2);
  const pct = (part * 100n * scale) / total;
  return Number(pct) / 10 ** (digits + 2);
}

export function fmtUsd(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—';
  const v = Number(n);
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `$${(v / 1_000).toFixed(1)}K`;
  return `$${v.toFixed(2)}`;
}

export function fmtTimestamp(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
}
