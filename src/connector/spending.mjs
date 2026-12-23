// The spending book. Every call is reserved at its largest possible cost BEFORE it
// is sent, then settled with what the provider reports. Without a ledger it is held
// in memory. With a ledger ({ load(day), save(day, usd) }, e.g. the local store) every
// change is saved before the call goes out, so the caps still hold after a restart;
// if the ledger cannot be read or saved, the call is refused and nothing is sent.
// The numbers book what the call WOULD cost at the model's list price, so the mock
// rehearses the real caps; the mock itself spends nothing.

import { IntelError } from '../intel/contract.mjs';

export const DEFAULT_CAPS = Object.freeze({ perCallUsd: 0.5, perDayUsd: 2 });
export const HARD_CAPS = Object.freeze({ perCallUsd: 2, perDayUsd: 5 });

export function resolveCaps(given = {}) {
  const out = { ...DEFAULT_CAPS };
  for (const [key, value] of Object.entries(given)) {
    if (!(key in HARD_CAPS)) throw new IntelError(`Unknown cap: ${key}`);
    if (!Number.isFinite(value) || value <= 0 || value > HARD_CAPS[key]) {
      throw new IntelError(`${key} must be a number above 0 and at most ${HARD_CAPS[key]}.`);
    }
    out[key] = value;
  }
  if (out.perCallUsd > out.perDayUsd) throw new IntelError('The per-call cap cannot be above the per-day cap.');
  return Object.freeze(out);
}

const dayOf = (date) => date.toISOString().slice(0, 10); // the UTC day

export function createSpendingBook({ caps, now = () => new Date(), ledger } = {}) {
  const limit = resolveCaps(caps);
  if (ledger !== undefined && (typeof ledger?.load !== 'function' || typeof ledger?.save !== 'function')) {
    throw new IntelError('A spending ledger needs load(day) and save(day, usd).');
  }
  const days = new Map();
  const unavailable = () => new IntelError('The spending book is not available, so nothing was sent.');
  const spentOn = (day) => {
    if (!ledger) return days.get(day) ?? 0;
    let value;
    try { value = ledger.load(day); } catch { throw unavailable(); }
    if (value === undefined || value === null) return 0;
    if (!Number.isFinite(value) || value < 0) throw unavailable();
    return value;
  };
  const write = (day, usd) => {
    if (!ledger) { days.set(day, usd); return; }
    try { ledger.save(day, usd); } catch { throw unavailable(); }
  };
  return {
    caps: limit,
    // null when a saved book cannot be read (for example while the store is closed).
    spentToday: () => { try { return spentOn(dayOf(now())); } catch { return null; } },
    // Returns a reservation, or throws and books nothing.
    reserve(maxCostUsd) {
      if (!Number.isFinite(maxCostUsd) || maxCostUsd < 0) throw new IntelError('The cost estimate is not a number.');
      if (maxCostUsd > limit.perCallUsd) throw new IntelError(`This call could cost up to $${maxCostUsd.toFixed(4)}, above the per-call cap of $${limit.perCallUsd}. Nothing was sent.`);
      const day = dayOf(now());
      const before = spentOn(day);
      if (before + maxCostUsd > limit.perDayUsd) throw new IntelError(`The per-day cap of $${limit.perDayUsd} would be passed. Nothing was sent.`);
      write(day, before + maxCostUsd); // saved before anything is sent
      let open = true;
      return {
        // Replaces the reserved maximum with the real cost. If a provider reports MORE than
        // the estimate, the larger real cost is booked (the book must never under-count).
        settle(actualUsd) {
          if (!open) return;
          open = false;
          const real = Number.isFinite(actualUsd) && actualUsd >= 0 ? actualUsd : maxCostUsd;
          // If a saved book cannot be updated now, the reserved maximum stays booked (never under-counts).
          try { write(day, Math.max(0, spentOn(day) - maxCostUsd + real)); } catch { /* keeps the maximum */ }
        },
        maxCostUsd,
      };
    },
  };
}
