// Usage and token accounting per provider, model and day (PREPARED; the mock fills it too).
// It keeps numbers only: provider, model, tokens, list-price cost, real cost, outcome.
// Never the prompt or the reply. The money limits themselves stay in spending.mjs.

const dayOf = (iso) => String(iso).slice(0, 10);

export function createUsageLog({ now = () => new Date().toISOString(), max = 5000 } = {}) {
  const rows = [];
  return Object.freeze({
    record({ provider, model, inputTokens = 0, outputTokens = 0, costUsd = 0, realCostUsd = 0, outcome = 'done', simulated = true }) {
      for (const [k, v] of Object.entries({ inputTokens, outputTokens, costUsd, realCostUsd })) {
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new Error(`${k} must be a number of 0 or more.`);
      }
      if (!['done', 'refused', 'failed'].includes(outcome)) throw new Error('outcome must be done, refused or failed.');
      rows.push(Object.freeze({ at: now(), provider: String(provider), model: String(model), inputTokens, outputTokens, costUsd, realCostUsd, outcome, simulated: simulated === true }));
      if (rows.length > max) rows.shift();
    },
    /** Totals grouped by day, provider and model. */
    totals({ day } = {}) {
      const out = new Map();
      for (const r of rows) {
        if (day && dayOf(r.at) !== day) continue;
        const key = `${dayOf(r.at)}|${r.provider}|${r.model}`;
        const t = out.get(key) ?? { day: dayOf(r.at), provider: r.provider, model: r.model, calls: 0, failed: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, realCostUsd: 0 };
        t.calls += 1;
        if (r.outcome !== 'done') t.failed += 1;
        t.inputTokens += r.inputTokens;
        t.outputTokens += r.outputTokens;
        t.costUsd += r.costUsd;
        t.realCostUsd += r.realCostUsd;
        out.set(key, t);
      }
      return [...out.values()];
    },
    size: () => rows.length,
  });
}
