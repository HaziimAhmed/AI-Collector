// The owner's limits for one research run. Every limit is a number: there is no
// "unlimited". Reaching a limit on calls, time, tokens or cost stops the run.
// Using up searches only ends searching: the other work goes on without it.

import { POLICY } from './policy.mjs';

export const DEFAULT_LIMITS = {
  maxCalls: null, // null: the planned agents plus 3 for an approved revision
  maxMinutes: 20,
  maxWebSearches: 8, // 0 switches searching off
  maxPageReads: 8, // 0 switches page reading off
  maxTokens: 400_000, // everything counted: new, cached and written
  maxCostUsd: 2, // at API prices; under a subscription it is not a bill
};

export function resolveLimits(given = {}, plannedCalls) {
  const limits = { ...DEFAULT_LIMITS };
  for (const [name, value] of Object.entries(given)) {
    if (value === undefined) continue;
    if (!(name in DEFAULT_LIMITS)) throw new Error(`Unknown limit: ${name}`);
    if (!Number.isFinite(value) || value < 0) throw new Error(`The limit ${name} must be 0 or more.`);
    limits[name] = value;
  }
  limits.maxCalls ??= plannedCalls + 3;
  if (!POLICY.pageReading) limits.maxPageReads = 0;
  return limits;
}

export const emptyTotals = () => ({ calls: 0, tokens: 0, searches: 0, pageReads: 0, costUsd: 0 });

// The name of a limit that ends the run, or '' if the run may go on.
export function reachedLimit(totals, limits) {
  if (totals.calls >= limits.maxCalls) return 'calls';
  if (totals.tokens >= limits.maxTokens) return 'tokens';
  if (totals.costUsd >= limits.maxCostUsd) return 'cost';
  return '';
}
