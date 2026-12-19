// كل القراءات بتاعة الفحص في مكان واحد: العقد، الكود، الفهرس، السوق.
// الـCLI والـbot بيستخدموا نفس الدالة، فمهما كان السطح اللي بيوصل للمستخدم
// فالوقائع واحدة.

import { parseAddress } from './address.js';
import { readChain } from './chainread.js';
import { getJettonInfo, getHolders, getAccountCode } from './tonapi.js';
import { getPairs } from './market.js';
import { getMasterIndexed, getWalletsIndexed } from './toncenter3.js';
import { contentKind, offchainUri } from './decode.js';
import { toncenterCellFromBoc } from './storage.js';
import { resolveWalletCode } from './code.js';
import { bocRootHash } from './boc.js';
import { loadRegistry, walletEntry, minterEntry } from './registry.js';
import { buildFlags } from './checks.js';
import { t } from './i18n.js';


/**
 * opts: { holders = true, market = true }
 * بيرجع نفس الشكل اللي التقرير والسجل بيستهلكوه.
 */
export async function inspect(target, opts = {}) {
  const { holders: withHolders = true, market: withMarket = true } = opts;
  const notes = [];
  const address = parseAddress(target);

  // العقد بيتقرا مرتين: الـget-method وdata cell بتاع الماستر، والاتنين
  // بيتفكّوا بكودنا. اللي ميقدرش يتقرا بيقول «مش معروف»، مش «مفيش».
  const chainRead = await readChain(address.raw, notes);
  const res = chainRead.methodStack ? { stack: chainRead.methodStack, exitCode: 0 } : null;

  const totalSupply = chainRead.totalSupply;
  const mintableRaw = chainRead.mintable === null || chainRead.mintable === undefined
    ? null
    : chainRead.mintable
      ? -1n
      : 0n;
  const admin = chainRead.admin;

  const contentItem = res ? res.stack[3] : chainRead.contentCell ? toncenterCellFromBoc(chainRead.contentCell) : null;
  const content = contentItem ? contentKind(contentItem) : 'unknown';

  const walletItem = res ? res.stack[4] : chainRead.walletCodeCell ? toncenterCellFromBoc(chainRead.walletCodeCell) : null;
  const walletCode = walletItem
    ? await resolveWalletCode(walletItem, notes)
    : { kind: 'unknown', hash: null, computed: null, verified: false, boc: null };

  // كل اللي مش معتمد على بعضه بيتطلب في نفس الوقت: الـbot بيرد على واحد
  // مستني في الشات، ومش معقول نستنى طلب ورا طلب على هوستات مختلفة.
  const [indexerR, indexedR, holdersR, marketR, masterR] = await Promise.allSettled([
    getJettonInfo(address.friendly),
    getMasterIndexed(address.friendly),
    withHolders ? getHolders(address.friendly, 10) : Promise.resolve(null),
    withMarket ? getPairs(address.friendly) : Promise.resolve(null),
    getAccountCode(address.friendly),
  ]);

  let indexer = null;
  if (indexerR.status === 'fulfilled') {
    const info = indexerR.value;
    indexer = {
      name: info?.metadata?.name ?? null,
      symbol: info?.metadata?.symbol ?? null,
      decimals: info?.metadata?.decimals !== undefined ? Number(info.metadata.decimals) : null,
      verification: info?.verification ?? null,
      holdersCount: info?.holders_count ?? null,
      admin: info?.admin ?? null,
      codeHashHex: info?.code_hash ? Buffer.from(info.code_hash, 'base64').toString('hex') : null,
    };
  } else {
    notes.push(t('notes.indexer_meta_failed', { message: indexerR.reason?.message ?? String(indexerR.reason) }));
  }

  // الفهرس البديل: toncenter v3. بيغطي الاسم والرمز والخانات والأدمن وبصمة
  // الكود لما tonapi يرفض.
  let indexed = null;
  if (indexedR.status === 'fulfilled') indexed = indexedR.value;
  else notes.push(t('notes.v3_failed', { message: indexedR.reason?.message ?? String(indexedR.reason) }));

  if (indexed && !indexer) {
    indexer = {
      name: indexed.name,
      symbol: indexed.symbol,
      decimals: indexed.decimals,
      verification: null,
      holdersCount: null,
      admin: indexed.adminRaw ? { address: indexed.adminRaw } : null,
      codeHashHex: indexed.codeHashHex,
    };
  }

  let holders = null;
  if (withHolders) {
    if (holdersR.status === 'fulfilled' && holdersR.value) {
      const h = holdersR.value;
      holders = Array.isArray(h?.addresses)
        ? h.addresses.map((a) => (typeof a === 'string' ? { owner: { address: a, name: null }, balance: null } : a))
        : null;
    } else if (holdersR.status === 'rejected') {
      notes.push(t('notes.indexer_holders_failed', { message: holdersR.reason?.message ?? String(holdersR.reason) }));
    }

    if (!holders) {
      try {
        const ws = await getWalletsIndexed(address.friendly, 10);
        if (ws.length) {
          holders = ws
            .filter((w) => w.owner && w.balance !== null && w.balance !== undefined)
            .map((w) => ({ owner: { address: w.owner, name: null }, balance: String(w.balance) }));
        }
      } catch (err) {
        notes.push(t('notes.v3_holders_failed', { message: err.message }));
      }
    }
  }

  let market = null;
  if (withMarket) {
    if (marketR.status === 'fulfilled') market = { pairs: marketR.value ?? [] };
    else notes.push(t('notes.market_failed', { message: marketR.reason?.message ?? String(marketR.reason) }));
  }

  const registry = loadRegistry();
  const walletImpl = walletEntry(registry, walletCode.hash);

  let minterCodeHash = indexer?.codeHashHex ?? null;
  let minterVerified = false;
  if (masterR.status === 'fulfilled') {
    try {
      const computed = bocRootHash(masterR.value).toString('hex');
      minterVerified = !indexer?.codeHashHex || computed === indexer.codeHashHex;
      minterCodeHash = computed;
      if (!minterVerified) notes.push(t('notes.master_hash_mismatch'));
    } catch (err) {
      notes.push(t('notes.master_hash_failed', { message: err.message }));
    }
  } else {
    notes.push(t('notes.master_hash_failed', { message: masterR.reason?.message ?? String(masterR.reason) }));
  }

  const minterImpl = minterEntry(registry, minterCodeHash);

  const chain = {
    totalSupply,
    decimals: indexer?.decimals ?? null,
    mintable: mintableRaw === null ? null : mintableRaw === -1n,
    admin,
    adminIndexed: indexed?.adminRaw ?? null,
    adminStorage: chainRead.storage?.admin?.kind ?? null,
    contentKind: content,
    contentUri: content === 'offchain' && contentItem ? offchainUri(contentItem) : null,
  };

  const flags = buildFlags({
    chain,
    walletCode,
    walletImpl,
    minterCodeHash,
    minterImpl,
    indexer: indexer ? { ...indexer, holders } : null,
    market,
  });

  return {
    address,
    token: { name: indexer?.name ?? null, symbol: indexer?.symbol ?? null, decimals: indexer?.decimals ?? null },
    chain,
    walletCode,
    walletImpl,
    minterCodeHash,
    minterVerified,
    minterImpl,
    flags,
    notes,
    meta: { fetchedAt: new Date() },
    raw: { exitCode: res?.exitCode ?? null, stack: res?.stack ?? null, chainRead, indexer },
  };
}
