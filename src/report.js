// عرض التقرير. كل النصوص من ملف اللغة، والدليل تحت كل سطر بمصدره.

import { statusLabel } from './checks.js';
import { fmtInt, fmtTimestamp, fmtUnits } from './format.js';
import { t, implText } from './i18n.js';
import { diffEntries } from './history.js';

const RULE = '─'.repeat(66);
const HEAVY = '═'.repeat(66);

const pad = (s, n = 15) => (String(s).length >= n ? String(s) : String(s) + ' '.repeat(n - String(s).length));

/** أرقام الأسئلة مضغوطة: 3، 4، 5، 6، 8 -> 3–6، 8 */
function compressNumbers(nums) {
  const sorted = [...nums].sort((a, b) => a - b);
  const out = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j += 1;
    if (j - i >= 2) out.push(`${sorted[i]}–${sorted[j]}`);
    else out.push(sorted.slice(i, j + 1).join('، '));
    i = j + 1;
  }
  return out.join('، ');
}

/**
 * الأسئلة اللي مش معروفة بتتجمّع بالسبب مش بالسطر: عشر أسئلة واقفة على
 * «الكود مش في السجل» هي سبب واحد. التفصيل بيفضل في قسم التفاصيل.
 */
function unknownCauses(flags, walletImpl) {
  const map = new Map();
  for (const f of flags) {
    if (f.status !== 'unknown') continue;
    const cause = f.key === 'liquidity' || f.key === 'lplock' ? f.key : !walletImpl ? 'code' : f.key;
    if (!map.has(cause)) map.set(cause, []);
    map.get(cause).push(f.n);
  }
  return [...map.entries()].map(([cause, nums]) => ({ cause, nums }));
}

function causeLine(c) {
  const cause = causeText(c.cause);
  if (c.nums.length === 1) return t('report.cause_line_one', { question: String(c.nums[0]), cause });
  return t('report.cause_line', { questions: compressNumbers(c.nums), cause });
}

function causeText(cause) {
  const key = `report.cause.${cause}`;
  const v = t(key);
  if (v !== key) return v;
  const short = `bot.short.${cause}`;
  const s2 = t(short);
  return s2 !== short ? s2 : cause;
}

export function renderReport({ address, token, chain, walletCode, walletImpl, minterCodeHash, minterVerified, minterImpl, flags, notes, meta }) {
  const out = [];
  out.push(HEAVY);
  out.push(`  ${t('report.title')}`);
  out.push(HEAVY);
  const nameLine = token.symbol ? `${token.name ?? ''} (${token.symbol})`.trim() : (token.name ?? '—');
  out.push(`${pad(t('report.label_name'))} ${nameLine}`);
  out.push(`${pad(t('report.label_address'))} ${address.friendly}`);
  out.push(`${pad(t('report.label_raw'))} ${address.raw}`);
  out.push(`${pad(t('report.label_network'))} TON mainnet`);
  out.push(`${pad(t('report.label_time'))} ${fmtTimestamp(meta.fetchedAt)} ${t('report.label_time_suffix')}`);
  if (token.decimals !== null && token.decimals !== undefined) {
    out.push(
      `${pad(t('report.label_supply'))} ${t('report.supply_line', {
        supply: fmtUnits(chain.totalSupply, token.decimals),
        symbol: token.symbol ?? '',
        raw: fmtInt(chain.totalSupply),
      })}`,
    );
  } else {
    out.push(`${pad(t('report.label_supply'))} ${t('report.supply_raw_line', { raw: fmtInt(chain.totalSupply) })}`);
  }

  // ── code identity ──────────────────────────────────────────────────────
  out.push('');
  out.push(RULE);
  out.push(`  ${t('report.code_section')}`);
  out.push(RULE);
  if (walletCode?.hash) {
    const kind = walletCode.kind === 'library' ? t('report.code_kind_library') : t('report.code_kind_inline');
    out.push(`${pad(t('report.code_wallet'))} ${kind}`);
    out.push(`${pad('')} ${t('report.code_hash', { hash: walletCode.hash })}`);
    if (walletCode.kind === 'library') {
      out.push(`${pad('')} ${walletCode.verified ? t('report.code_verified_ok') : t('report.code_verified_fail')}`);
    }
    out.push(
      `${pad('')} ${walletImpl ? t('report.code_known', { name: implText(walletImpl.id, 'name') }) : t('report.code_unknown_impl')}`,
    );
  } else {
    out.push(`${pad(t('report.code_wallet'))} ${t('report.code_no_wallet')}`);
  }
  if (minterCodeHash) {
    out.push(`${pad(t('report.code_master'))} ${t('report.code_hash', { hash: minterCodeHash })}`);
    out.push(`${pad('')} ${minterVerified ? t('report.code_computed_local') : t('report.code_computed_indexer')}`);
    out.push(
      `${pad('')} ${minterImpl ? t('report.code_known', { name: implText(minterImpl.id, 'name') }) : t('report.code_unknown_impl')}`,
    );
    if (minterImpl?.admin_irreversible) {
      out.push(`${pad('')} ${t('report.code_admin_irreversible')}`);
    }
  } else {
    out.push(`${pad(t('report.code_master'))} ${t('report.code_no_master')}`);
  }

  // ── summary ────────────────────────────────────────────────────────────
  out.push('');
  out.push(RULE);
  out.push(`  ${t('report.summary_section')}`);
  out.push(RULE);
  for (const f of flags) out.push(`${f.n}) ${f.question} ← ${f.summary}`);
  const causes = unknownCauses(flags, walletImpl);
  if (causes.length) {
    out.push('');
    out.push(`  ${t('report.cause_head')}`);
    for (const c of causes) {
      out.push(`  • ${causeLine(c)}`);
    }
  }
  out.push('');

  // ── details ────────────────────────────────────────────────────────────
  out.push(RULE);
  out.push(`  ${t('report.details_section')}`);
  out.push(RULE);
  for (const f of flags) {
    out.push('');
    out.push(`${f.n}) ${f.question}`);
    out.push(`   ${t('report.details_status', { answer: f.answer })}`);
    for (const e of f.evidence) {
      out.push(`   • ${e.text}`);
      out.push(`     [${e.source}]`);
    }
  }
  out.push('');

  // ── unknowns ───────────────────────────────────────────────────────────
  const unknowns = flags.filter((f) => f.status === 'unknown');
  out.push(RULE);
  out.push(`  ${t('report.unknowns_section')}`);
  out.push(RULE);
  if (unknowns.length) {
    for (const c of unknownCauses(flags, walletImpl)) {
      out.push(`  • ${causeLine(c)}`);
    }
  } else {
    out.push(`  ${t('report.unknowns_none')}`);
  }
  out.push(`  • ${t('report.unknowns_note')}`);
  out.push('');

  // ── sources / limits ───────────────────────────────────────────────────
  out.push(RULE);
  out.push(`  ${t('report.sources_section')}`);
  out.push(RULE);
  for (const key of ['sources_chain', 'sources_code', 'sources_impl', 'sources_indexer', 'sources_market', 'sources_spec', 'sources_no_advice']) {
    out.push(`  • ${t(`report.${key}`)}`);
  }
  if (notes?.length) {
    out.push('');
    out.push(`  ${t('report.sources_notes')}`);
    for (const n of notes) out.push(`  • ${n}`);
  }
  out.push('');
  out.push(`  ${t('report.disclaimer')}`);
  out.push(HEAVY);
  return out.join('\n');
}

export function renderJson({ address, token, chain, walletCode, walletImpl, minterCodeHash, minterVerified, minterImpl, flags, notes, meta }) {
  return {
    ok: true,
    lang: t('lang'),
    fetched_at: meta.fetchedAt.toISOString(),
    network: 'ton-mainnet',
    address: { friendly: address.friendly, raw: address.raw, workchain: address.workchain },
    token: {
      name: token.name ?? null,
      symbol: token.symbol ?? null,
      decimals: token.decimals ?? null,
      total_supply_raw: chain.totalSupply.toString(),
      total_supply:
        token.decimals !== null && token.decimals !== undefined
          ? fmtUnits(chain.totalSupply, token.decimals, 8)
          : null,
    },
    code: {
      wallet: {
        kind: walletCode?.kind ?? null,
        hash: walletCode?.hash ?? null,
        hash_verified_against_library: walletCode?.verified ?? null,
        known_implementation_id: walletImpl?.id ?? null,
        known_implementation: walletImpl ? implText(walletImpl.id, 'name') : null,
        source: walletImpl?.source ?? null,
        can_lock_wallet: walletImpl?.can_lock_wallet ?? null,
        master_can_move_balance: walletImpl?.master_can_move_balance ?? null,
      },
      minter: {
        hash: minterCodeHash ?? null,
        hash_computed_locally: Boolean(minterCodeHash),
        hash_matches_indexer: minterVerified ?? null,
        known_implementation_id: minterImpl?.id ?? null,
        known_implementation: minterImpl ? implText(minterImpl.id, 'name') : null,
        source: minterImpl?.source ?? null,
        has_upgrade: minterImpl?.has_upgrade ?? null,
        has_change_metadata: minterImpl?.has_change_metadata ?? null,
        has_call_to: minterImpl?.has_call_to ?? null,
      },
    },
    chain: {
      mintable: chain.mintable,
      admin: chain.admin?.kind === 'std' ? chain.admin.raw : null,
      content_kind: chain.contentKind,
      content_uri: chain.contentUri ?? null,
    },
    flags: flags.map((f) => ({
      n: f.n,
      key: f.key,
      question: f.question,
      status: f.status,
      status_label: statusLabel(f.status),
      answer: f.answer,
      evidence: f.evidence,
    })),
    notes: notes ?? [],
  };
}

export function renderError(message, extra = []) {
  const out = [HEAVY, `  ${t('report.error_title')}`, HEAVY, `  ${message}`];
  for (const e of extra) out.push(`  ${e}`);
  out.push(HEAVY);
  return out.join('\n');
}

// ── السجل التاريخي ─────────────────────────────────────────────────────────

function entryLine(entry) {
  const admin = entry.admin === 'none' ? t('history.value_empty') : entry.admin ? `${entry.admin.slice(0, 14)}…` : t('history.value_unread');
  const supply =
    entry.total_supply === null
      ? t('history.value_unread')
      : entry.decimals !== null && entry.decimals !== undefined
        ? fmtUnits(BigInt(entry.total_supply), entry.decimals)
        : fmtInt(entry.total_supply);
  const meta =
    entry.metadata_kind === 'onchain'
      ? t('history.value_onchain')
      : entry.metadata_kind === 'offchain'
        ? t('history.value_offchain')
        : t('history.value_unread');
  const top10 = entry.top10_share_pct === null ? '—' : `${Number(entry.top10_share_pct).toFixed(2)}%`;
  return [
    t('history.entry_admin', { value: admin }),
    t('history.entry_master', { value: entry.master_code_hash ? `${entry.master_code_hash.slice(0, 10)}…` : '—' }),
    t('history.entry_wallet', { value: entry.wallet_code_hash ? `${entry.wallet_code_hash.slice(0, 10)}…` : '—' }),
    t('history.entry_supply', { value: supply }),
    t('history.entry_meta', { value: meta }),
    t('history.entry_top10', { value: top10 }),
  ].join('  |  ');
}

/** سطر العملة الواحدة في تشغيل --snapshot. */
export function renderSnapshotLine({ address, entry, events, previous, fileChanged, token }) {
  const out = [];
  const name = token?.symbol ? `${token.symbol} (${address.friendly.slice(0, 10)}…)` : address.friendly;
  out.push(`${fileChanged ? '✎' : '='} ${name}`);
  out.push(`   ${entry.date}  ${entryLine(entry)}`);
  if (!previous) {
    out.push(`   ${t('history.first_line')}`);
  } else if (!events.length) {
    out.push(`   ${t('history.no_change', { date: previous.date })}`);
  } else {
    for (const e of events) out.push(`   • ${e.text}`);
  }
  if (!fileChanged) out.push(`   ${t('history.file_unchanged')}`);
  return out.join('\n');
}

/** الخط الزمني الكامل لعملة، من الأقدم للأحدث. */
export function renderHistory(history) {
  const entries = [...(history.entries ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  const latest = entries[entries.length - 1] ?? {};
  const name = latest.token_symbol ? `${latest.token_name ?? ''} (${latest.token_symbol})`.trim() : latest.token_name ?? '';

  const out = [];
  out.push(HEAVY);
  out.push(`  ${t('history.timeline_title', { name: name || '—' })}`);
  out.push(`  ${history.address ?? ''}`);
  out.push(`  ${t('history.timeline_span', { days: entries.length, first: entries[0]?.date ?? '—', last: latest.date ?? '—' })}`);
  out.push(HEAVY);

  let total = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    out.push('');
    out.push(`${e.date}  ${entryLine(e)}`);
    if (e.metadata_uri) out.push(`              ${t('history.meta_uri', { uri: e.metadata_uri })}`);
    if (i === 0) continue;
    const events = diffEntries(entries[i - 1], e);
    total += events.length;
    for (const ev of events) out.push(`   • ${ev.text}`);
  }

  out.push('');
  out.push(RULE);
  out.push(`  ${t('history.total', { events: total, days: entries.length })}`);
  out.push(`  ${t('history.total_note')}`);
  out.push(HEAVY);
  return out.join('\n');
}
