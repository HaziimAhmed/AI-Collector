// Key management. A "key store" is anything with { has, get, set, remove }.
// The default wraps the engine's in-memory key store; a vault-backed store can be
// plugged in later with the same four functions.
//
// Rules: a key is never returned by status, never logged, never in any JSON.
// Only has() is public. The hub reads a key (get) only after the live gate
// has said yes, which never happens in this delivery.

import { createKeyStore } from '../connector/keystore.mjs';
import { HubError } from './errors.mjs';

const HIDDEN = '[key held in the engine]';
const NAME = /^[a-z0-9-]{1,30}$/;

export function isKeyStore(s) {
  return s !== null && typeof s === 'object' && ['has', 'get', 'set', 'remove'].every((f) => typeof s[f] === 'function');
}

// Wraps the existing engine key store in the four-function shape.
export function fromEngineKeyStore(store = createKeyStore()) {
  return Object.freeze({
    has: (id) => store.has(id),
    get: (id) => store.use(id, (key) => key),
    set: (id, key) => store.set(id, key),
    remove: (id) => store.clear(id),
  });
}

// The only key object the rest of the hub sees.
export function createKeyring(impl = fromEngineKeyStore()) {
  if (!isKeyStore(impl)) throw new HubError('A key store needs has, get, set and remove.', 'BAD_KEYS');
  const check = (id) => { if (typeof id !== 'string' || !NAME.test(id)) throw new HubError('The key needs a provider name (letters, digits, dashes).', 'BAD_KEYS'); };
  return Object.freeze({
    has(id) { check(id); return impl.has(id) === true; },
    set(id, key) { check(id); impl.set(id, key); },
    remove(id) { check(id); impl.remove(id); },
    // Used only by providers, and only after the live gate allowed the call.
    get(id) { check(id); return impl.get(id); },
    // Which providers have a key. Names only, never values.
    held(ids) { return Object.fromEntries(ids.map((id) => [id, impl.has(id) === true])); },
    toJSON: () => HIDDEN,
    toString: () => HIDDEN,
    [Symbol.for('nodejs.util.inspect.custom')]: () => HIDDEN,
  });
}
