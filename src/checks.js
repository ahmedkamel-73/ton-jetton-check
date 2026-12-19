// الفحوص نفسها. كل سؤال بياخد دليله ومصدره، والنصوص كلها من ملف اللغة.
// السؤال بيتجاوب "أيوه" أو "لأ" بس لما الكود نفسه يتقرا ويتقارن؛ غير كده
// «مش معروف من الأونشين».

import { fmtInt, fmtPct, fmtUnits, fmtUsd } from './format.js';
import { shortAddress } from './address.js';
import { t, implText } from './i18n.js';

export function sources() {
  return {
    CHAIN: t('src.chain'),
    CODE: t('src.code'),
    IMPL: t('src.impl'),
    SOURCE: t('src.source'),
    SPEC: t('src.spec'),
    INDEXER: t('src.indexer'),
    MARKET: t('src.market'),
  };
}

export function statusLabel(status) {
  return t(`status.${status}`);
}

export function buildFlags({ chain, walletCode, walletImpl, minterCodeHash, minterImpl, indexer, market }) {
  const SRC = sources();
  const UNKNOWN = t('status.unknown');
  const flags = [];
  const decimals = chain.decimals;
  const supply = chain.totalSupply;
  const admin = chain.admin;
  const adminPresent = admin?.kind === 'std';

  // ── 1) who controls the master ───────────────────────────────────────────
  {
    const evidence = [];
    if (adminPresent) {
      evidence.push({ text: t('flag.admin.ev_address', { address: admin.raw }), source: SRC.CHAIN });
      const idxAdmin = indexer?.admin;
      if (idxAdmin) {
        const bits = [idxAdmin.is_wallet ? t('flag.admin.ev_wallet') : t('flag.admin.ev_contract')];
        if (idxAdmin.name) bits.push(t('flag.admin.ev_name', { name: idxAdmin.name }));
        if (idxAdmin.is_scam) bits.push(t('flag.admin.ev_scam'));
        evidence.push({ text: bits.join(' — '), source: SRC.INDEXER });
      }
    } else if (admin?.kind === 'none') {
      evidence.push({ text: t('flag.admin.ev_none'), source: SRC.CHAIN });
    }
    flags.push({
      n: 1,
      key: 'admin',
      question: t('flag.admin.question'),
      status: adminPresent ? 'yes' : 'no',
      answer: t(adminPresent ? 'flag.admin.answer_yes' : 'flag.admin.answer_no'),
      summary: t(adminPresent ? 'flag.admin.summary_yes' : 'flag.admin.summary_no'),
      evidence,
    });
  }

  // ── 2) mint authority ────────────────────────────────────────────────────
  {
    const flagText =
      chain.mintable === null
        ? t('flag.mint.ev_flag_unknown')
        : t(chain.mintable ? 'flag.mint.ev_flag_true' : 'flag.mint.ev_flag_false');
    const evidence = [
      { text: flagText, source: SRC.CHAIN },
      {
        text: adminPresent ? t('flag.mint.ev_admin', { address: admin.raw }) : t('flag.mint.ev_admin_none'),
        source: SRC.CHAIN,
      },
    ];
    if (minterImpl?.has_mint) {
      evidence.push({ text: t('flag.mint.ev_minter_has_mint'), source: SRC.SOURCE });
    }

    let status;
    let answer;
    let summary;
    if (!adminPresent && chain.mintable === true) {
      status = 'unknown';
      answer = t('flag.mint.answer_contradiction');
      summary = t('flag.mint.summary_contradiction');
      evidence.push({ text: t('flag.mint.ev_contradiction'), source: SRC.CHAIN });
    } else if (!adminPresent && chain.mintable === false) {
      status = 'no';
      answer = t('flag.mint.answer_no');
      summary = t('flag.mint.summary_no');
    } else if (adminPresent && chain.mintable === true) {
      status = 'yes';
      answer = t('flag.mint.answer_yes');
      summary = t('flag.mint.summary_yes');
    } else if (adminPresent && chain.mintable === false) {
      status = 'unknown';
      answer = t('flag.mint.answer_admin_flag0');
      summary = UNKNOWN;
      evidence.push({ text: t('flag.mint.ev_admin_flag0'), source: SRC.CHAIN });
    } else {
      status = 'unknown';
      answer = UNKNOWN;
      summary = UNKNOWN;
    }
    flags.push({ n: 2, key: 'mint', question: t('flag.mint.question'), status, answer, summary, evidence });
  }

  // ── 3) can the admin lock (freeze) a wallet ──────────────────────────────
  {
    const evidence = [];
    let status = 'unknown';
    let answer = UNKNOWN;
    let summary = UNKNOWN;

    if (walletImpl) {
      evidence.push({ text: t('flag.freeze.ev_impl', { name: implText(walletImpl.id, 'name') }), source: SRC.IMPL });
      evidence.push({ text: walletImpl.source, source: SRC.SOURCE });
      if (walletCode?.verified) {
        evidence.push({ text: t('flag.freeze.ev_hash_ok', { hash: walletCode.hash.slice(0, 16) }), source: SRC.CODE });
      }
      evidence.push({ text: implText(walletImpl.id, 'lock_detail'), source: SRC.SOURCE });

      if (walletImpl.can_lock_wallet) {
        if (adminPresent) {
          status = 'yes';
          answer = t('flag.freeze.answer_yes');
          summary = t('flag.freeze.summary_yes');
          evidence.push({ text: t('flag.freeze.ev_mechanism'), source: SRC.SOURCE });
        } else {
          status = 'no';
          answer = t('flag.freeze.answer_no_admin');
          summary = t('flag.freeze.summary_no_admin');
          evidence.push({ text: t('flag.freeze.ev_no_admin'), source: SRC.CHAIN });
        }
      } else {
        status = 'no';
        answer = t('flag.freeze.answer_no');
        summary = t('flag.freeze.summary_no');
      }
    } else {
      evidence.push({
        text: walletCode?.hash
          ? t('flag.freeze.ev_unknown_hash', { hash: walletCode.hash.slice(0, 16) })
          : t('flag.freeze.ev_no_code'),
        source: SRC.CODE,
      });
      evidence.push({ text: t('flag.freeze.ev_no_guess'), source: SRC.CODE });
    }

    flags.push({ n: 3, key: 'freeze', question: t('flag.freeze.question'), status, answer, summary, evidence });
  }

  // ── 4) can the admin move or burn someone else's balance ─────────────────
  {
    const evidence = [];
    let status = 'unknown';
    let answer = UNKNOWN;
    let summary = UNKNOWN;

    if (walletImpl) {
      const moveDetail = implText(walletImpl.id, 'move_detail');
      evidence.push({ text: moveDetail, source: SRC.SOURCE });
      if (walletImpl.master_can_move_balance) {
        if (minterImpl?.has_call_to && !moveDetail.includes('call_to')) {
          evidence.push({ text: t('flag.forcemove.ev_callto'), source: SRC.SOURCE });
        }
        if (adminPresent) {
          status = 'yes';
          answer = t('flag.forcemove.answer_yes');
          summary = t('flag.forcemove.summary_yes');
        } else {
          status = 'no';
          answer = t('flag.forcemove.answer_no_admin');
          summary = t('flag.forcemove.summary_no_admin');
        }
      } else {
        status = 'no';
        answer = t('flag.forcemove.answer_no');
        summary = t('flag.forcemove.summary_no');
      }
    } else {
      evidence.push({ text: t('flag.forcemove.ev_unknown'), source: SRC.CODE });
    }

    flags.push({
      n: 4,
      key: 'forcemove',
      question: t('flag.forcemove.question'),
      status,
      answer,
      summary,
      evidence,
    });
  }

  // ── 5) metadata change ───────────────────────────────────────────────────
  {
    const evidence = [];
    if (chain.contentKind === 'onchain') {
      evidence.push({ text: t('flag.metadata.ev_onchain'), source: SRC.CHAIN });
    } else if (chain.contentKind === 'offchain') {
      evidence.push({
        text: chain.contentUri
          ? t('flag.metadata.ev_offchain_uri', { uri: chain.contentUri })
          : t('flag.metadata.ev_offchain'),
        source: SRC.CHAIN,
      });
    }
    if (minterImpl?.has_change_metadata) {
      evidence.push({ text: t('flag.metadata.ev_has_change'), source: SRC.SOURCE });
    } else if (minterImpl) {
      evidence.push({ text: t('flag.metadata.ev_no_change'), source: SRC.SOURCE });
    } else {
      evidence.push({ text: t('flag.metadata.ev_unknown_minter'), source: SRC.CODE });
    }

    let status = 'unknown';
    let answer = UNKNOWN;
    let summary = UNKNOWN;
    if (minterImpl) {
      if (minterImpl.has_change_metadata) {
        if (adminPresent) {
          status = 'yes';
          answer = t('flag.metadata.answer_yes');
          summary = t('flag.metadata.summary_yes');
        } else {
          status = 'no';
          answer = t('flag.metadata.answer_no_admin');
          summary = t('flag.metadata.summary_no_admin');
        }
      } else {
        status = 'no';
        answer = t('flag.metadata.answer_no');
        summary = t('flag.metadata.summary_no');
      }
    }

    flags.push({ n: 5, key: 'metadata', question: t('flag.metadata.question'), status, answer, summary, evidence });
  }

  // ── 6) code upgrade ──────────────────────────────────────────────────────
  {
    const evidence = [];
    let status = 'unknown';
    let answer = UNKNOWN;
    let summary = UNKNOWN;
    if (minterImpl) {
      evidence.push({ text: t('flag.upgrade.ev_impl', { name: implText(minterImpl.id, 'name') }), source: SRC.IMPL });
      evidence.push({ text: minterImpl.source, source: SRC.SOURCE });
      if (minterImpl.has_upgrade) {
        evidence.push({ text: t('flag.upgrade.ev_has'), source: SRC.SOURCE });
        if (adminPresent) {
          status = 'yes';
          answer = t('flag.upgrade.answer_yes');
          summary = t('flag.upgrade.summary_yes');
        } else {
          status = 'no';
          answer = t('flag.upgrade.answer_no_admin');
          summary = t('flag.upgrade.summary_no_admin');
        }
      } else {
        status = 'no';
        answer = t('flag.upgrade.answer_no');
        summary = t('flag.upgrade.summary_no');
      }
    } else {
      evidence.push({ text: t('flag.upgrade.ev_unknown'), source: SRC.CODE });
    }
    flags.push({ n: 6, key: 'upgrade', question: t('flag.upgrade.question'), status, answer, summary, evidence });
  }

  // ── 7) supply cap ────────────────────────────────────────────────────────
  {
    const supplyText =
      decimals === null || decimals === undefined
        ? t('flag.cap.ev_supply_raw', { raw: fmtInt(supply) })
        : t('flag.cap.ev_supply', { supply: fmtUnits(supply, decimals), raw: fmtInt(supply) });
    flags.push({
      n: 7,
      key: 'cap',
      question: t('flag.cap.question'),
      status: 'no',
      answer: t('flag.cap.answer'),
      summary: t('flag.cap.summary'),
      evidence: [
        { text: t('flag.cap.ev_spec'), source: SRC.SPEC },
        { text: supplyText, source: SRC.CHAIN },
      ],
    });
  }

  // ── 8) can trading be stopped ────────────────────────────────────────────
  {
    const evidence = [];
    let status = 'unknown';
    let answer = UNKNOWN;
    let summary = UNKNOWN;
    if (walletImpl) {
      if (walletImpl.can_lock_wallet) {
        evidence.push({ text: t('flag.pause.ev_lock'), source: SRC.SOURCE });
        if (adminPresent) {
          status = 'yes';
          answer = t('flag.pause.answer_yes');
          summary = t('flag.pause.summary_yes');
        } else {
          status = 'no';
          answer = t('flag.pause.answer_no_admin');
          summary = t('flag.pause.summary_no_admin');
        }
      } else {
        status = 'no';
        answer = t('flag.pause.answer_no');
        summary = t('flag.pause.summary_no');
        evidence.push({ text: implText(walletImpl.id, 'lock_detail'), source: SRC.SOURCE });
      }
    } else {
      evidence.push({ text: t('flag.forcemove.ev_unknown'), source: SRC.CODE });
    }
    evidence.push({ text: t('flag.pause.ev_dex'), source: SRC.MARKET });
    flags.push({ n: 8, key: 'pause', question: t('flag.pause.question'), status, answer, summary, evidence });
  }

  // ── 9) holder distribution ───────────────────────────────────────────────
  {
    const evidence = [];
    let status = 'unknown';
    let answer = UNKNOWN;
    let summary = UNKNOWN;

    if (indexer?.holders?.length) {
      const top = indexer.holders.slice(0, 10);
      const top1 = top[0];
      const top10 = top.reduce((acc, h) => acc + BigInt(h.balance), 0n);
      const who = top1.owner?.name ?? shortAddress(top1.owner?.address);
      evidence.push({ text: t('flag.holders.ev_top1', { pct: fmtPct(BigInt(top1.balance), supply), who }), source: SRC.INDEXER });
      evidence.push({ text: t('flag.holders.ev_top10', { pct: fmtPct(top10, supply) }), source: SRC.INDEXER });
      if (indexer.holdersCount) {
        evidence.push({ text: t('flag.holders.ev_count', { n: fmtInt(indexer.holdersCount) }), source: SRC.INDEXER });
      }
      evidence.push({ text: t('flag.holders.ev_source'), source: SRC.INDEXER });
      status = 'info';
      answer = t('flag.holders.answer', { top1: fmtPct(BigInt(top1.balance), supply), top10: fmtPct(top10, supply) });
      summary = t('flag.holders.summary', { pct: fmtPct(top10, supply) });
    } else {
      evidence.push({ text: t('flag.holders.ev_none'), source: SRC.INDEXER });
    }

    flags.push({ n: 9, key: 'holders', question: t('flag.holders.question'), status, answer, summary, evidence });
  }

  // ── 10) liquidity ────────────────────────────────────────────────────────
  {
    const evidence = [];
    let status = 'unknown';
    let answer = UNKNOWN;
    let summary = UNKNOWN;

    if (market?.pairs?.length) {
      const sorted = [...market.pairs].sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0));
      const totalUsd = sorted.reduce((acc, p) => acc + (p.liquidity?.usd ?? 0), 0);
      evidence.push({ text: t('flag.liquidity.ev_total', { n: fmtInt(sorted.length), usd: fmtUsd(totalUsd) }), source: SRC.MARKET });
      for (const p of sorted.slice(0, 3)) {
        evidence.push({
          text: t('flag.liquidity.ev_pair', {
            dex: p.dexId,
            base: p.baseToken?.symbol ?? '?',
            quote: p.quoteToken?.symbol ?? '?',
            usd: fmtUsd(p.liquidity?.usd),
            url: p.url ?? '',
          }),
          source: SRC.MARKET,
        });
      }
      status = 'info';
      answer = t('flag.liquidity.answer', { usd: fmtUsd(totalUsd), n: fmtInt(sorted.length) });
      summary = t('flag.liquidity.summary', { usd: fmtUsd(totalUsd) });
    } else {
      evidence.push({ text: t('flag.liquidity.ev_none'), source: SRC.MARKET });
    }

    flags.push({ n: 10, key: 'liquidity', question: t('flag.liquidity.question'), status, answer, summary, evidence });
  }

  // ── 11) LP lock ──────────────────────────────────────────────────────────
  {
    flags.push({
      n: 11,
      key: 'lplock',
      question: t('flag.lplock.question'),
      status: 'unknown',
      answer: UNKNOWN,
      summary: UNKNOWN,
      evidence: [
        { text: t('flag.lplock.ev_why'), source: SRC.MARKET },
        { text: t('flag.lplock.ev_noread'), source: SRC.MARKET },
      ],
    });
  }

  // ── 12) verification ─────────────────────────────────────────────────────
  {
    const v = indexer?.verification;
    const label = v ? t(`flag.verified.${v}`) : null;
    const answer = v
      ? label !== `flag.verified.${v}`
        ? label
        : t('flag.verified.unknown_state', { v })
      : UNKNOWN;
    flags.push({
      n: 12,
      key: 'verified',
      question: t('flag.verified.question'),
      status: v ? 'info' : 'unknown',
      answer,
      summary: v ? answer : UNKNOWN,
      evidence: [{ text: v ? t('flag.verified.ev', { v }) : t('flag.verified.ev_none'), source: SRC.INDEXER }],
    });
  }

  return flags;
}
