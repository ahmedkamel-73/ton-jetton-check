#!/usr/bin/env node
// jetton-check — تقرير عربي (أو إنجليزي) عن عملة TON من بيانات الأونشين وكودها، وسجل تاريخي.
//
//   node bin/jetton-check.js <عنوان>              فحص كامل
//   node bin/jetton-check.js --snapshot           سطر النهارده + الأحداث الجديدة
//   node bin/jetton-check.js --history <عنوان>    الخط الزمني
//   node bin/jetton-check.js --track / --untrack / --tracked

import { existsSync, readFileSync } from 'node:fs';
import { parseAddress } from '../src/address.js';
import { renderReport, renderJson, renderError, renderHistory, renderSnapshotLine } from '../src/report.js';
import {
  HISTORY_DIR,
  TRACKED_FILE,
  buildEntry,
  diffEntries,
  historyPath,
  loadHistory,
  saveHistory,
  loadTracked,
  saveTracked,
  upsertEntry,
} from '../src/history.js';
import { setLang, t } from '../src/i18n.js';
import { inspect } from '../src/inspect.js';

function parseArgs(argv) {
  const opts = {
    json: false,
    holders: true,
    market: true,
    raw: false,
    snapshot: false,
    historyTarget: null,
    track: null,
    untrack: null,
    listTracked: false,
    lang: process.env.JETTON_LANG || 'ar',
    dir: HISTORY_DIR,
    trackedFile: TRACKED_FILE,
    targets: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') opts.json = true;
    else if (a === '--no-holders') opts.holders = false;
    else if (a === '--no-market') opts.market = false;
    else if (a === '--raw') opts.raw = true;
    else if (a === '--snapshot') opts.snapshot = true;
    else if (a === '--history') opts.historyTarget = argv[++i];
    else if (a === '--track') opts.track = argv[++i];
    else if (a === '--untrack') opts.untrack = argv[++i];
    else if (a === '--tracked') opts.listTracked = true;
    else if (a === '--lang') opts.lang = argv[++i];
    else if (a === '--history-dir') opts.dir = argv[++i];
    else if (a === '--tracked-file') opts.trackedFile = argv[++i];
    else if (a === '-h' || a === '--help') opts.help = true;
    else opts.targets.push(a);
  }
  return opts;
}

// ── السجل ──────────────────────────────────────────────────────────────────

async function runSnapshot(opts) {
  const tracked = loadTracked(opts.trackedFile);
  if (!tracked.addresses.length) {
    console.log(t('cli.snapshot_empty'));
    return 0;
  }

  let changedFiles = 0;
  let totalEvents = 0;

  for (const item of tracked.addresses) {
    const target = typeof item === 'string' ? item : item.address;
    let address;
    try {
      address = parseAddress(target);
    } catch (err) {
      console.log(`✗ ${target} — ${err.message}`);
      continue;
    }

    try {
      const result = await inspect(target, { ...opts, holders: true, market: false });
      const entry = buildEntry(result);
      const history = loadHistory(address, opts.dir);
      const { history: next, previous } = upsertEntry(history, entry);
      const events = diffEntries(previous, entry);

      const before = JSON.stringify(history.entries ?? []);
      const after = JSON.stringify(next.entries);
      const fileChanged = before !== after;
      if (fileChanged) {
        saveHistory(next, address, opts.dir);
        changedFiles += 1;
      }
      totalEvents += events.length;

      console.log(renderSnapshotLine({ address, entry, events, previous, fileChanged, token: result.token }));
    } catch (err) {
      console.log(t('cli.snapshot_failed', { target, message: err.message }));
    }
  }

  console.log('');
  console.log(
    changedFiles
      ? t('history.snapshot_done_changed', { files: changedFiles, events: totalEvents })
      : t('history.snapshot_done_none'),
  );
  return 0;
}

function printHistory(target, opts) {
  const address = parseAddress(target);
  const history = loadHistory(address, opts.dir);
  if (!history.entries?.length) {
    console.log(renderError(t('history.no_history'), [t('history.expected_path', { path: historyPath(address, opts.dir) })]));
    return 1;
  }
  console.log(renderHistory(history));
  return 0;
}

function track(target, opts) {
  const address = parseAddress(target);
  const data = loadTracked(opts.trackedFile);
  const exists = data.addresses.some((a) => (typeof a === 'string' ? a : a.address) === address.friendly);
  if (exists) {
    console.log(t('cli.track_exists', { address: address.friendly }));
    return 0;
  }
  data.addresses.push({ address: address.friendly });
  saveTracked(data, opts.trackedFile);
  console.log(t('cli.track_added', { address: address.friendly }));
  console.log(t('cli.track_file', { file: opts.trackedFile }));
  return 0;
}

function untrack(target, opts) {
  const address = parseAddress(target);
  const data = loadTracked(opts.trackedFile);
  const before = data.addresses.length;
  data.addresses = data.addresses.filter((a) => (typeof a === 'string' ? a : a.address) !== address.friendly);
  if (data.addresses.length === before) {
    console.log(t('cli.untrack_missing', { address: address.friendly }));
    return 0;
  }
  saveTracked(data, opts.trackedFile);
  console.log(t('cli.untrack_removed', { address: address.friendly }));
  console.log(t('cli.untrack_kept'));
  return 0;
}

function listTracked(opts) {
  const data = loadTracked(opts.trackedFile);
  if (!data.addresses.length) {
    console.log(t('cli.tracked_none'));
    return 0;
  }
  console.log(t('cli.tracked_header', { n: data.addresses.length }));
  for (const item of data.addresses) {
    const addr = typeof item === 'string' ? item : item.address;
    let extra = '';
    try {
      const a = parseAddress(addr);
      const p = historyPath(a, opts.dir);
      if (existsSync(p)) {
        const h = JSON.parse(readFileSync(p, 'utf8'));
        extra = t('cli.tracked_days', { n: h.entries?.length ?? 0 });
      }
    } catch {
      /* ignore */
    }
    console.log(`  ${addr}${extra}`);
  }
  return 0;
}

// ── main ───────────────────────────────────────────────────────────────────

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  try {
    setLang(opts.lang);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }

  const noCommand =
    !opts.snapshot && !opts.historyTarget && !opts.track && !opts.untrack && !opts.listTracked && opts.targets.length === 0;
  if (opts.help || noCommand) {
    console.log(t('cli.help'));
    process.exit(opts.help ? 0 : 1);
  }

  if (opts.snapshot) process.exit(await runSnapshot(opts));
  if (opts.historyTarget) process.exit(printHistory(opts.historyTarget, opts));
  if (opts.track) process.exit(track(opts.track, opts));
  if (opts.untrack) process.exit(untrack(opts.untrack, opts));
  if (opts.listTracked) process.exit(listTracked(opts));

  let failed = false;
  for (const target of opts.targets) {
    try {
      const result = await inspect(target, opts);
      if (opts.json) {
        const payload = renderJson(result);
        if (opts.raw) payload.raw = result.raw;
        console.log(JSON.stringify(payload, null, 2));
      } else {
        console.log(renderReport(result));
        if (opts.raw) {
          console.log('\n── raw stack');
          console.log(JSON.stringify(result.raw, null, 2));
        }
      }
    } catch (err) {
      failed = true;
      if (opts.json) console.log(JSON.stringify({ ok: false, error: err.message, target }, null, 2));
      else console.log(renderError(err.message, [t('cli.error_address', { address: target })]));
    }
  }
  process.exit(failed ? 2 : 0);
}

main().catch((err) => {
  console.error(renderError(t('cli.error_unexpected', { message: err.message })));
  process.exit(1);
});
