// The connector's own outbound guard: a list of the only hosts a live adapter may
// ever reach. It is EMPTY. Adding a host is a code change that needs the owner's
// approval (and a live adapter also needs Stage 2, a key and a per-call approval).
// The mock has no endpoint, so it never reaches this list at all.

import { IntelError } from '../intel/contract.mjs';

export const ALLOWED_HOSTS = Object.freeze([]);

export function checkEndpoint(adapter) {
  if (adapter.kind === 'mock') return;
  let host;
  try { host = new URL(adapter.endpoint).hostname.toLowerCase(); } catch { throw new IntelError('The provider address is not valid.'); }
  if (!ALLOWED_HOSTS.includes(host)) throw new IntelError(`The outbound guard does not allow ${host}. Nothing was sent.`);
}
