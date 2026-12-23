// Model routing. A task class (draft, summarize, classify, reason, bulk-extract)
// has an ordered list of candidates (provider + size tier) and a cost ceiling.
// The router walks the list in order and takes the first candidate that is:
//   - not locked (live calls are locked in this delivery),
//   - healthy enough (a provider that is "down" is skipped until its cool-down ends),
//   - within the cost ceiling, the per-call cap and the per-day budget
//     (checked through the existing spending book).
// It is deterministic: the same inputs give the same route. With everything
// locked it routes to the mock provider and says so in plain English.

import { costOf } from '../../engine/estimate.mjs';
import { liveCallsAllowed, liveCallsWhyNot, estimateCostUsd } from './providers.mjs';
import { HubError, LiveLocked, NoRoute } from './errors.mjs';

export const TASK_CLASSES = Object.freeze(['draft', 'summarize', 'classify', 'reason', 'bulk-extract']);
// The mock uses the engine's own model names for each tier.
export const MOCK_MODEL = Object.freeze({ small: 'haiku', medium: 'sonnet', large: 'opus' });

const c = (provider, tier) => Object.freeze({ provider, tier });
export const ROUTES = Object.freeze({
  draft: Object.freeze({ ceilingUsd: 0.05, tokens: { input: 1000, output: 1000 }, candidates: [c('anthropic', 'medium'), c('openai', 'medium'), c('mock', 'medium')] }),
  summarize: Object.freeze({ ceilingUsd: 0.02, tokens: { input: 1000, output: 500 }, candidates: [c('anthropic', 'small'), c('openai', 'small'), c('mock', 'small')] }),
  classify: Object.freeze({ ceilingUsd: 0.01, tokens: { input: 500, output: 100 }, candidates: [c('anthropic', 'small'), c('openai', 'small'), c('mock', 'small')] }),
  reason: Object.freeze({ ceilingUsd: 0.25, tokens: { input: 1000, output: 1000 }, candidates: [c('anthropic', 'large'), c('anthropic', 'medium'), c('openai', 'medium'), c('mock', 'large')] }),
  'bulk-extract': Object.freeze({ ceilingUsd: 0.02, tokens: { input: 1000, output: 500 }, candidates: [c('openai', 'small'), c('anthropic', 'small'), c('mock', 'small')] }),
});

const money = (n) => `$${n.toFixed(4)}`;

// providers: { id: { kind: 'mock'|'live', tiers? } }   gate(id) -> { stage, keyPresent, ownerAuthorization }
export function createRouter({ providers, health, gate, book, routes = ROUTES } = {}) {
  for (const [name, value] of Object.entries({ providers, health, gate, book })) {
    if (value === undefined) throw new HubError(`The router needs ${name}.`, 'BAD_CONFIG');
  }

  const priceOf = (cand, tokens) => (providers[cand.provider]?.kind === 'mock'
    ? costOf({ inputTokens: tokens.input, outputTokens: tokens.output }, MOCK_MODEL[cand.tier])
    : estimateCostUsd(cand.provider, cand.tier, { inputTokens: tokens.input, outputTokens: tokens.output }));

  function skipReason(cand, spec, tokens) {
    const p = providers[cand.provider];
    if (!p) return 'it is not a known provider';
    if (p.kind === 'live') {
      const ctx = gate(cand.provider);
      if (!liveCallsAllowed(ctx)) return `live calls are locked at Stage ${ctx.stage}`;
    }
    if (!health.usable(cand.provider)) return 'its health is down and it is cooling off';
    let cost;
    try { cost = priceOf(cand, tokens); } catch { return 'its tier has no price'; }
    if (cost > spec.ceilingUsd) return `its estimated cost ${money(cost)} is above the ${money(spec.ceilingUsd)} ceiling for this task`;
    if (cost > book.caps.perCallUsd) return `its estimated cost ${money(cost)} is above the per-call cap of ${money(book.caps.perCallUsd)}`;
    const spent = book.spentToday();
    if (spent === null) return 'the spending book cannot be read';
    if (spent + cost > book.caps.perDayUsd) return `the per-day budget of ${money(book.caps.perDayUsd)} would be passed (spent today ${money(spent)})`;
    return null;
  }

  function explainResult(r, first) {
    const lines = [];
    const what = `For a "${r.taskClass}" task`;
    if (r.provider === first.provider && r.tier === first.tier) {
      lines.push(`${what} the first choice, ${r.provider} (${r.tier}), is available and was chosen.`);
    } else {
      lines.push(`${what} the first choice was ${first.provider} (${first.tier}).`);
      const allLocked = r.skipped.length > 0 && r.skipped.every((s) => s.reason.startsWith('live calls are locked'));
      if (allLocked) lines.push(`Every live provider is locked (${r.skipped.map((s) => s.provider).join(', ')}), so no money can be spent.`);
      else for (const s of r.skipped) lines.push(`${s.provider} (${s.tier}) was skipped because ${s.reason}.`);
      if (r.simulated) lines.push('So the task goes to the built-in mock provider. Its reply is simulated and no money is spent.');
      else lines.push(`So ${r.provider} (${r.tier}) was chosen.`);
    }
    lines.push(`Estimated cost ${money(r.estimatedCostUsd)} (ceiling ${money(r.ceilingUsd)}).`);
    return lines.join(' ');
  }

  // options.provider forces one provider (a live one throws LiveLocked while locked).
  function route(taskClass, { provider, tokens } = {}) {
    const spec = Object.hasOwn(routes, taskClass) ? routes[taskClass] : undefined;
    if (!spec) throw new HubError(`Unknown task class "${String(taskClass).slice(0, 30)}". Choose: ${Object.keys(routes).join(', ')}.`, 'BAD_TASK_CLASS');
    const est = { input: tokens?.input ?? spec.tokens.input, output: tokens?.output ?? spec.tokens.output };
    if (![est.input, est.output].every((n) => Number.isInteger(n) && n >= 0 && n <= 200_000)) throw new HubError('Token estimates must be whole numbers from 0 to 200000.', 'BAD_LIMIT');

    let list = spec.candidates;
    if (provider !== undefined) {
      const p = Object.hasOwn(providers, provider) ? providers[provider] : undefined;
      if (!p) throw new HubError(`Unknown provider "${String(provider).slice(0, 30)}".`, 'UNKNOWN_PROVIDER');
      if (p.kind === 'live') {
        const ctx = gate(provider);
        if (!liveCallsAllowed(ctx)) throw new LiveLocked(provider, liveCallsWhyNot(ctx)); // before anything else
      }
      list = spec.candidates.filter((x) => x.provider === provider);
      if (!list.length) throw new NoRoute(`${provider} is not a candidate for "${taskClass}" tasks.`);
    }

    const skipped = [];
    for (const cand of list) {
      const why = skipReason(cand, spec, est);
      if (why) { skipped.push({ provider: cand.provider, tier: cand.tier, reason: why }); continue; }
      const kind = providers[cand.provider].kind;
      const simulated = kind === 'mock';
      const result = {
        taskClass, provider: cand.provider, tier: cand.tier,
        model: simulated ? MOCK_MODEL[cand.tier] : providers[cand.provider].tiers[cand.tier].model,
        kind, simulated, estimatedCostUsd: priceOf(cand, est), ceilingUsd: spec.ceilingUsd, skipped,
      };
      return Object.freeze({ ...result, explanation: explainResult(result, list[0]) });
    }
    throw new NoRoute(`No provider can take a "${taskClass}" task right now. ${skipped.map((s) => `${s.provider}/${s.tier}: ${s.reason}.`).join(' ')}`, skipped);
  }

  return Object.freeze({
    route,
    explain: (taskClass, options) => route(taskClass, options).explanation,
    // One line per task class for the status page. Never throws.
    table() {
      return Object.keys(routes).map((taskClass) => {
        try {
          const r = route(taskClass);
          return { taskClass, provider: r.provider, tier: r.tier, model: r.model, status: r.simulated ? 'MOCK' : 'BLOCKED', explanation: r.explanation, estimatedCostUsd: r.estimatedCostUsd, ceilingUsd: r.ceilingUsd };
        } catch (error) {
          return { taskClass, provider: null, tier: null, model: null, status: 'BLOCKED', explanation: String(error.message).slice(0, 300), estimatedCostUsd: null, ceilingUsd: routes[taskClass].ceilingUsd };
        }
      });
    },
  });
}
