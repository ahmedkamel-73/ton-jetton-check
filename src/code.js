// Gets the jetton's wallet code off the chain and turns it into a hash we can
// compare against known implementations.
//
// Two shapes exist:
//  - inline code: the code cell itself is in the master, we hash it locally.
//  - library reference: the cell is an exotic pointer to a 256-bit library
//    hash. The code lives in a masterchain library, and the library hash IS
//    the code cell's hash. We fetch the library, hash what comes back, and
//    check it equals the pointer. That check is what makes the answer
//    chain-anchored rather than "the API said so".

import { getLibrary } from './tonapi.js';
import { bocRootHash } from './boc.js';
import { decodeWalletCode } from './decode.js';
import { t } from './i18n.js';

export async function resolveWalletCode(stackItem, notes) {
  const d = decodeWalletCode(stackItem);

  if (d.kind === 'library') {
    try {
      const boc = await getLibrary(d.hash);
      const computed = bocRootHash(boc).toString('hex');
      return {
        kind: 'library',
        hash: d.hash,
        computed,
        verified: computed === d.hash,
        bytes: boc.length,
        boc,
      };
    } catch (err) {
      notes.push(t('notes.library_failed', { message: err.message }));
      return { kind: 'library', hash: d.hash, computed: null, verified: false, boc: null };
    }
  }

  if (d.kind === 'inline') {
    try {
      const computed = bocRootHash(d.boc).toString('hex');
      return {
        kind: 'inline',
        hash: computed,
        computed,
        verified: true,
        bytes: d.boc.length,
        boc: d.boc,
      };
    } catch (err) {
      notes.push(t('notes.inline_hash_failed', { message: err.message }));
      return { kind: 'inline', hash: null, computed: null, verified: false, boc: d.boc };
    }
  }

  return { kind: d.kind ?? 'unknown', hash: null, computed: null, verified: false, boc: null };
}
