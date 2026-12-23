// Runs the chosen agents, within the owner's limits and approvals. The engine is
// passed in as an "adapter", so the same code serves Option A (Claude Code) and a
// later Option B (an AI service):
//
//   adapter({ instructions, message, model, limits, signal })  -> { text, usage }
//   adapter.search({ query, model, limits, signal })           -> { results, usage }
//
// Agents never search. The engine sends the approved queries itself, and the
// search call is given the query only, never the brief or any result.

import { loadFoundation } from './load.mjs';
import { makePlan } from './plan.mjs';
import { buildMessage } from './messages.mjs';
import { readResult, applyChanges } from './results.mjs';
import { resolveLimits, emptyTotals, reachedLimit } from './limits.mjs';
import { estimate, costOf, priceOf } from './estimate.mjs';
import { isSynthetic } from './synthetic.mjs';
import { queriesFor } from './research.mjs';
import { POLICY } from './policy.mjs';
import { cleanBrief, missingFields } from '../src/modules/audience/answers.js';

const TASK = 'Do your role for this brief. Reply with the JSON object only.';
const REVISE = 'Revise your earlier result to answer the objections. Keep what survives, ' +
  'and say what you could not resolve. Reply with the JSON object only.';

export async function runResearch({
  brief, agents: choice, adapter,
  approve = async () => false, // without a clear yes, nothing runs
  limits: given = {},
  model = 'sonnet',
  now = Date.now,
}) {
  const clean = cleanBrief(brief);
  const missing = missingFields(clean);
  if (missing.length) throw new Error(`The brief is missing: ${missing.join(', ')}`);
  if (adapter.live && !isSynthetic(clean)) {
    throw new Error('Live runs accept only the made-up briefs in engine/synthetic/.');
  }
  priceOf(model); // refuses an unknown model

  const foundation = loadFoundation();
  const plan = makePlan(choice);
  // The searches are fixed before the run, and the owner sees them word for word.
  const needsResearch = plan.some((step) => foundation.get(step.agent).web);
  const queries = needsResearch && adapter.search ? queriesFor(clean, given.maxWebSearches) : [];
  const limits = resolveLimits(given, plan.length + queries.length);

  const results = new Map(); // agent name -> latest result
  const usage = [];
  const failed = [];
  const objections = [];
  const notes = [];
  const totals = emptyTotals();
  let changes = [];
  let stopped = '';
  let deadline = 0;
  let waited = 0; // time spent waiting for the owner does not count
  let research = null; // search results of this run, once fetched
  const seen = new Set(); // web addresses that searches returned
  const succeeded = new Set(); // agents with a usable result
  const pagesReadable = POLICY.pageReading;

  function report() {
    return {
      agentsRun: usage.map((u) => u.id),
      verified: succeeded.has('verifier'),
      challenged: succeeded.has('challenger'),
      stopped,
      notes,
      failed,
      results: [...results.values()],
      objections,
      queries,
      research: research ?? [],
      verifierChanges: changes,
      usage,
      totals,
      limits,
    };
  }

  const ask = async (request) => {
    const from = now();
    const approved = (await approve({ ...request, model, limits })) === true;
    if (deadline) waited += now() - from;
    return approved;
  };
  const first = {
    type: 'run',
    agents: plan.map((step) => step.agent),
    queries,
    estimate: estimate({ brief: clean, steps: plan, foundation, limits, model, queries: queries.length }),
  };
  if (!await ask(first)) {
    stopped = 'Not approved. Nothing was run.';
    return report();
  }
  deadline = now() + limits.maxMinutes * 60_000;

  function stop(limit, where) {
    stopped = `Stopped: the ${limit} limit was reached${where ? ` ${where}` : ''}.`;
  }

  function count(name, id, used, ms) {
    const costUsd = used.estimatedCostUsd ?? costOf(used, model);
    const tokens = (used.inputTokens ?? 0) + (used.outputTokens ?? 0)
      + (used.cacheWriteTokens ?? 0) + (used.cacheReadTokens ?? 0);
    totals.tokens += tokens;
    totals.searches += used.searches ?? 0;
    totals.pageReads += used.pageReads ?? 0;
    totals.costUsd += costUsd;
    usage.push({ agent: name, id, ms, ...used, tokens, costUsd });
  }

  // One model call, counted against every limit. "send" does the calling.
  async function spend(name, id, send) {
    const limit = now() >= deadline + waited ? 'time' : reachedLimit(totals, limits);
    if (!stopped && limit) stop(limit);
    if (stopped) return null;
    totals.calls += 1;

    const left = {
      webSearches: Math.max(0, limits.maxWebSearches - totals.searches),
      tokens: limits.maxTokens - totals.tokens,
      costUsd: limits.maxCostUsd - totals.costUsd,
    };
    const started = now();
    let reply;
    try {
      reply = await send({
        model, limits: left, signal: AbortSignal.timeout(Math.max(1, deadline + waited - started)),
      });
    } catch (error) {
      // A broken isolation check stops everything.
      if (error.isolation) throw error;
      failed.push({ agent: name, id, reason: error.message });
      if (error.usage) count(name, id, error.usage, now() - started);
      if (error.limit) stop(error.limit, `during ${name}`);
      // Without usage numbers the limits cannot be enforced, so the run ends.
      else stopped = `Stopped: ${name} failed and its usage is unknown.`;
      return null;
    }
    count(name, id, reply.usage ?? {}, now() - started);
    if (!Number.isFinite(reply.usage?.inputTokens) || !Number.isFinite(reply.usage?.outputTokens)) {
      stopped = `Stopped: ${name} did not report its usage.`;
    }
    for (const link of reply.usage?.sources ?? []) seen.add(link);
    return reply;
  }

  // Sends the approved queries, one call each. Nothing else is passed in.
  async function search() {
    if (research) return;
    research = [];
    for (const [index, query] of queries.entries()) {
      const reply = await spend('search', `search-${index + 1}`,
        (options) => adapter.search({ query, ...options }));
      if (!reply) return;
      research.push({ query, results: String(reply.results ?? '') });
    }
  }

  async function call(name, { id, earlier, task }) {
    const agent = foundation.get(name);
    let note = '';
    if (agent.web) {
      await search();
      if (research.length) earlier = [...earlier, { searchResults: research }];
      note = ' You cannot search or open pages. Use only the search results given here, '
        + 'and say what you could not check.';
    }
    const message = buildMessage({ brief: clean, agent, earlier, task: task + note });
    const reply = await spend(name, id,
      (options) => adapter({ instructions: agent.instructions, message, ...options }));
    if (!reply) return null;
    try {
      const result = readResult(reply.text, { agent: name, brief: clean, id, seen, pagesReadable });
      succeeded.add(name);
      return result;
    } catch (error) {
      failed.push({ agent: name, id, reason: error.message });
      return null;
    }
  }

  // One extra round, offered only if it fits the limits and the owner says yes.
  async function revise(serious, laterSteps) {
    const authors = [...results].map(([name, previous]) => ({
      name, previous, mine: serious.filter((o) => previous.points.some((p) => p.id === o.pointId)),
    })).filter((author) => author.mine.length);
    if (!authors.length || stopped) return;
    if (reachedLimit(totals, limits) || totals.calls + authors.length + laterSteps > limits.maxCalls) {
      notes.push('An extra round was not offered: it would pass your limits.');
      return;
    }
    const request = {
      type: 'revision',
      agents: authors.map((a) => a.name),
      objections: serious,
      used: { ...totals },
      estimate: estimate({
        brief: clean, foundation, model, limits, queries: 0,
        steps: authors.map(({ name }) => ({ agent: name, sees: [name] })),
      }),
    };
    if (!await ask(request)) {
      notes.push('An extra round was offered and not approved.');
      return;
    }
    for (const { name, previous, mine } of authors) {
      const revised = await call(name, {
        id: `${name}-revised`, task: REVISE, earlier: [previous, { objections: mine }],
      });
      if (revised) results.set(name, revised);
    }
  }

  for (const [index, step] of plan.entries()) {
    if (stopped) break;
    const later = plan.length - index - 1;
    const wanted = step.sees === 'all' ? [...results.keys()] : step.sees;
    const earlier = wanted.filter((name) => results.has(name)).map((name) => results.get(name));
    // The checkers also see what has been objected to so far.
    if (step.sees === 'all' && objections.length) earlier.push({ objections });
    if (step.agent === 'verifier' || step.agent === 'challenger') {
      if (![...results.keys()].some((name) => name !== 'intake-analyst')) continue;
    }

    const id = step.final ? `${step.agent}-final` : step.agent;
    const result = await call(step.agent, { id, earlier, task: TASK });
    if (!result) continue;

    if (step.agent === 'challenger') {
      objections.push(...result.objections);
      const serious = result.objections.filter((o) => o.severity !== 'minor');
      if (!step.final && serious.length) await revise(serious, later);
    } else {
      results.set(step.agent, result);
    }

    if (step.agent === 'verifier') {
      changes = applyChanges([...results.values()], result.changes, { pagesReadable });
    }
    if (step.agent === 'intake-analyst' && result.data.canProceed === false) {
      stopped = 'Something essential is missing from the brief. Answer the questions first.';
    }
  }

  return report();
}
