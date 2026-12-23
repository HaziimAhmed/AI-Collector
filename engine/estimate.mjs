// A rough estimate before a run. The prices were read from Anthropic's page; the
// quantities are GUESSES until real test runs are measured (F4).

import { buildMessage } from './messages.mjs';

export const PRICES = {
  checked: '2026-12-11',
  source: 'platform.claude.com/docs/en/about-claude/pricing',
  searchUsd: 0.01, // one web search
  models: { // US dollars per million tokens
    haiku: { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 },
    sonnet: { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
    opus: { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  },
};

// [low, high] for each guess.
export const ASSUMED = {
  lettersPerToken: [4, 2.5],
  programOverheadTokens: [500, 4000], // what the engine adds to each call
  earlierResultTokens: [600, 2500], // for each earlier result passed on
  outputTokens: [700, 3000],
  tokensPerSearch: [1500, 6000], // what one search returns
  searchReplyTokens: [100, 500],
  secondsPerCall: [20, 100],
  secondsPerSearch: [10, 40],
};

export function priceOf(model) {
  if (!Object.hasOwn(PRICES.models, model)) {
    throw new Error(`Choose a model: ${Object.keys(PRICES.models).join(', ')}.`);
  }
  return PRICES.models[model];
}

export function costOf(usage, model) {
  const price = priceOf(model);
  return ((usage.inputTokens ?? 0) * price.input
    + (usage.outputTokens ?? 0) * price.output
    + (usage.cacheWriteTokens ?? 0) * price.cacheWrite
    + (usage.cacheReadTokens ?? 0) * price.cacheRead) / 1_000_000
    + (usage.searches ?? 0) * PRICES.searchUsd;
}

// "steps" are the planned agent calls; "queries" is how many searches are made
// first, one small call each. Cache discounts are ignored, to stay high.
export function estimate({ brief, steps, foundation, limits, model, queries = 0 }) {
  const ends = [0, 1].map((end) => {
    const found = queries * ASSUMED.tokensPerSearch[end];
    const total = { tokens: 0, costUsd: 0, seconds: 0 };
    const add = (input, output, searches, seconds) => {
      total.tokens += input + output;
      total.costUsd += costOf({ inputTokens: input, outputTokens: output, searches }, model);
      total.seconds += seconds;
    };
    for (let i = 0; i < queries; i += 1) {
      // The search call reads its short query, then everything the search returned.
      add(2 * ASSUMED.programOverheadTokens[end] + ASSUMED.tokensPerSearch[end],
        ASSUMED.searchReplyTokens[end], 1, ASSUMED.secondsPerSearch[end]);
    }
    steps.forEach((step, index) => {
      const agent = foundation.get(step.agent);
      const letters = agent.instructions.length
        + buildMessage({ brief, agent, earlier: [], task: '' }).length;
      const earlier = step.sees === 'all' ? index : Math.min(step.sees.length, index);
      add(letters / ASSUMED.lettersPerToken[end] + ASSUMED.programOverheadTokens[end]
        + earlier * ASSUMED.earlierResultTokens[end] + (agent.web ? found : 0),
      ASSUMED.outputTokens[end], 0, ASSUMED.secondsPerCall[end]);
    });
    return total;
  });
  const pair = (key, round) => ends.map((total) => round(total[key]));
  const result = {
    calls: steps.length + queries,
    tokens: pair('tokens', (n) => Math.round(n / 1000) * 1000),
    minutes: pair('seconds', (n) => Math.max(1, Math.round(n / 60))),
    costUsd: pair('costUsd', (n) => Math.round(n * 100) / 100),
    searches: [queries, queries],
  };
  result.mayStopEarly = [
    result.tokens[1] > limits.maxTokens && 'tokens',
    result.costUsd[1] > limits.maxCostUsd && 'cost',
    result.minutes[1] > limits.maxMinutes && 'time',
    result.calls > limits.maxCalls && 'calls',
  ].filter(Boolean);
  return result;
}
