// نصوص البوت: تقرير قصير يتقري على الموبايل، والتقرير الكامل في رسايل متقطعة،
// والخط الزمني. كل النصوص من ملف اللغة.

import { t, implText } from '../i18n.js';
import { renderReport, renderHistory } from '../report.js';
import { shortAddress } from '../address.js';

// الأسئلة اللي بتفرق للمشتري في نص دقيقة.
const SHORT_KEYS = ['admin', 'mint', 'freeze', 'forcemove', 'upgrade', 'holders', 'liquidity'];

const TELEGRAM_LIMIT = 4000;

// بعض الأسئلة إجابتها في السطر القصير أوضح بكلمة واحدة، زي «الأدمن: موجود».
// لو مفيش قيمة قصيرة متسجلة، بنستخدم ملخص العلم نفسه.
function shortValue(key, flag) {
  const k = `bot.shortv.${key}_${flag.status}`;
  const v = t(k);
  return v === k ? flag.summary : v;
}

export function shortReport(result) {
  const { token, address, flags, walletCode, walletImpl, minterImpl, chain } = result;
  const out = [];
  const get = (k) => flags.find((f) => f.key === k);

  const title = token.symbol ? `${token.symbol}${token.name ? ` — ${token.name}` : ''}` : token.name ?? '—';
  out.push(`🔍 ${title}`);
  out.push(shortAddress(address.raw, 8, 4));
  out.push('');

  const admin = get('admin');
  const freeze = get('freeze');
  const move = get('forcemove');
  const holders = get('holders');
  const liquidity = get('liquidity');
  const mint = get('mint');

  // تلات سطور بيفرقوا للمشتري: مين بيتحكم، إيه اللي يقدر يعمله في رصيدك،
  // والمعروض متجمّع عند مين.
  out.push(`${t('bot.lead.control')}: ${controlLine(admin, chain)}`);
  out.push(`${t('bot.lead.balance')}: ${balanceLine(freeze, move, walletImpl)}`);
  out.push(`${t('bot.lead.supply')}: ${holdersLine(holders)}`);
  if (mint && mint.status !== 'unknown') {
    out.push(`${t('bot.lead.mint')}: ${shortValue('mint', mint)}`);
  }
  if (liquidity && liquidity.status !== 'unknown') {
    out.push(`${t('bot.lead.liquidity')}: ${liquidity.summary}`);
  }

  if (walletImpl) {
    const name = implText(walletImpl.id, 'name');
    out.push('');
    let line = walletCode?.verified ? t('bot.code_line', { name }) : t('bot.code_unverified', { name });
    // حقيقة عن الكود مش عن تاريخ العملة: لو الأدمن مش موجود، والتنفيذ نفسه
    // مفيهوش أي مسار يرجّع بيه أدمن، بنقول كده في سطر الكود.
    if (minterImpl?.admin_irreversible && admin?.status === 'no') {
      line += ` — ${t('bot.code_irreversible')}`;
    }
    out.push(line);
  } else if (walletCode?.hash) {
    out.push('');
    out.push(t('bot.code_unknown', { hash: walletCode.hash.slice(0, 12) }));
  }

  // اللي فضل مش مقروء: بنعدّ الأسباب مش السطور. عشر أسئلة كلها واقفة على
  // نفس السبب (الكود مش في السجل) هي سبب واحد، والتفصيل في /full.
  const shown = new Set(['admin', 'freeze', 'forcemove', 'holders']);
  if (mint && mint.status !== 'unknown') shown.add('mint');
  if (liquidity && liquidity.status !== 'unknown') shown.add('liquidity');
  const causes = new Set();
  for (const f of flags) {
    if (f.status !== 'unknown' || shown.has(f.key)) continue;
    if (f.key === 'liquidity' || f.key === 'lplock') causes.add(f.key);
    else if (!walletImpl) causes.add('code');
    else causes.add(f.key);
  }

  out.push('');
  out.push(causes.size ? unknownLine(causes.size) : t('bot.not_known_none'));
  out.push('');
  out.push(t('bot.footer'));
  return out.join('\n');
}

/** سطر التحكم: الأدمن من الأونشين، أو إن مفيش. */
function controlLine(admin, chain) {
  if (!admin) return t('bot.unknown_short');
  if (admin.status === 'yes') {
    const raw = chain?.admin?.raw;
    return raw ? t('bot.lead.control_admin', { address: shortAddress(raw, 6, 4) }) : t('bot.lead.control_some');
  }
  if (admin.status === 'no') return t('bot.lead.control_none');
  return t('bot.unknown_short');
}

/** سطر القدرة على رصيدك: تجميد + حركة أرصدة الغير. */
function balanceLine(freeze, move, walletImpl) {
  const fs = freeze?.status ?? 'unknown';
  const ms = move?.status ?? 'unknown';
  // لو السبب إن كود المحفظة مش معروف، بنقول السبب في السطر نفسه بدل
  // كلمة «مش مقروء» وهي وحدها.
  if (!walletImpl && (fs === 'unknown' || ms === 'unknown')) return t('bot.lead.balance_code_unknown');
  if (fs === 'yes' && ms === 'yes') return t('bot.lead.balance_both');
  if (fs === 'no' && ms === 'no') return t('bot.lead.balance_none');
  if (fs === 'yes' && ms === 'no') return t('bot.lead.balance_freeze_only');
  if (fs === 'no' && ms === 'yes') return t('bot.lead.balance_move_only');
  return t('bot.unknown_short');
}

/** سطر تركيز المعروض. */
function holdersLine(holders) {
  if (!holders || holders.status === 'unknown') return t('bot.unknown_short');
  return t('bot.lead.supply_pct', { pct: holders.summary });
}

/** «3 حاجات مش مقروءة» — العدد بالعربي الصح. */
function unknownLine(n) {
  if (n === 1) return t('bot.unknown_one');
  if (n === 2) return t('bot.unknown_two');
  return t('bot.unknown_many', { n });
}

/** التقرير الكامل مقسوم لرسايل تحت حد تليجرام. */
export function fullReportChunks(result) {
  const text = renderReport(result);
  const lines = text.split('\n');
  const chunks = [];
  let current = '';

  for (const line of lines) {
    if (current.length + line.length + 1 > TELEGRAM_LIMIT) {
      chunks.push(current);
      current = '';
    }
    current += (current ? '\n' : '') + line;
  }
  if (current) chunks.push(current);

  if (chunks.length <= 1) return chunks;
  return chunks.map((c, i) => `${t('bot.chunk_note', { i: i + 1, n: chunks.length })}\n${c}`);
}

export function historyText(history) {
  return renderHistory(history);
}

export function helpText() {
  return t('bot.help');
}
