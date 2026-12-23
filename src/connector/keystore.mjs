// Where a provider key would live. DESIGN: the key exists only inside the engine
// process, in memory, for one session. It is never written to disk, never logged,
// never returned to the bridge or the app, and never printed (toJSON, toString and
// inspect all show a placeholder). No real key is used anywhere in this build.

import { IntelError } from '../intel/contract.mjs';

const SHAPE = /^[\x21-\x7e]{16,200}$/; // visible characters only, no spaces or new lines
const HIDDEN = '[key held in the engine]';

export function createKeyStore() {
  const keys = new Map();
  const store = {
    set(provider, key) {
      if (typeof provider !== 'string' || !/^[a-z0-9-]{1,30}$/.test(provider)) throw new IntelError('The key needs a provider name.');
      if (typeof key !== 'string' || !SHAPE.test(key)) throw new IntelError('That does not look like a key. Nothing was stored.');
      keys.set(provider, key);
    },
    has: (provider) => keys.has(provider),
    // The key goes to the one function given here and to nothing else.
    async use(provider, fn) {
      if (!keys.has(provider)) throw new IntelError(`No key is held for ${provider}.`);
      return fn(keys.get(provider));
    },
    clear: (provider) => (provider === undefined ? keys.clear() : keys.delete(provider)),
    toJSON: () => HIDDEN,
    toString: () => HIDDEN,
    [Symbol.for('nodejs.util.inspect.custom')]: () => HIDDEN,
  };
  return Object.freeze(store);
}
