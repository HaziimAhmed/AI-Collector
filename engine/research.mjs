// Which searches a run will make: only approved ones, within the owner's limit.

import { APPROVED_QUERIES } from './queries.mjs';
import { syntheticName } from './synthetic.mjs';
import { DEFAULT_LIMITS } from './limits.mjs';

export function queriesFor(brief, maxWebSearches = DEFAULT_LIMITS.maxWebSearches) {
  const all = APPROVED_QUERIES[syntheticName(brief)] ?? [];
  return all.slice(0, Math.max(0, Math.floor(maxWebSearches) || 0));
}
