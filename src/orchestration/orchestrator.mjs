// The chief orchestrator. It picks the team for a task, orders the work, gives
// each agent only what it is allowed to see, checks each result, runs the
// review loop, resolves disagreements, and reports. It never publishes, spends,
// searches the web or calls a service: every agent call goes through the
// `runner` function the caller supplies (a fake in tests, a real agent later).

import { ROLES, TASKS, LOCKED } from './registry.mjs';
import { privacyReview } from './security.mjs';
import { IntelError, assertOk, isObject } from '../intel/contract.mjs';
import { validateResearchInput } from '../intel/research.mjs';

export const MAX_REVISIONS = 2;
export const MAX_RETRIES = 1;
const USABLE = new Set(['ok', 'needs-owner-review']);
const VERDICTS = ['pass', 'revise', 'block'];

// The order of work. Hard requirements first; optional ones only if present.
export function plan(task) {
  const list = TASKS[task];
  if (!list) throw new IntelError(`Unknown task: ${task}`);
  const chosen = new Set(list);
  for (const id of list) {
    for (const dep of ROLES[id].needs) {
      if (!chosen.has(dep)) throw new IntelError(`${id} needs ${dep}, which this task does not include.`);
    }
  }
  const deps = (id) => [...ROLES[id].needs, ...(ROLES[id].after ?? []).filter((d) => chosen.has(d))];
  const order = [];
  const left = new Set(list);
  while (left.size) {
    const next = list.find((id) => left.has(id) && deps(id).every((d) => !left.has(d)));
    if (!next) throw new IntelError('The task has a loop between roles.');
    order.push(next);
    left.delete(next);
  }
  return order;
}

// What one agent may see: its own permitted inputs and the results it depends on.
export function pickInputs(id, { brief, leads, outputs }) {
  const role = ROLES[id];
  const inputs = {};
  if (role.reads.includes('brief')) inputs.brief = brief;
  if (role.reads.includes('leads')) inputs.leads = leads;
  const declared = [...role.needs, ...(role.after ?? [])].filter((d) => d in outputs);
  inputs.from = Object.fromEntries(declared.map((d) => [d, outputs[d]]));
  return inputs;
}

// Checks a result's shape. Returns a problem text, or null when it is acceptable.
export function checkOutput(id, out) {
  const role = ROLES[id];
  if (role.runner === false) return 'this role is not run by an agent';
  if (!isObject(out)) return 'not an object';
  if (out.type !== role.outputType) return `expected type ${role.outputType}`;
  if (role.reviews) {
    if (!VERDICTS.includes(out.verdict)) return 'verdict must be pass, revise or block';
    if (out.verdict !== 'pass' && !Array.isArray(out.issues)) return 'issues must be a list when not passing';
  }
  if (id === 'copywriter' && !(Array.isArray(out.items) && out.items.length)) return 'items must be a non-empty list';
  return null;
}

// Decides from the reviewers' votes. Blocks beat revisions; nothing is ever
// auto-approved. Returns one of: blocked, owner-review, ready-for-owner-review.
export function resolve(votes) {
  const blocks = votes.filter((v) => v.verdict === 'block');
  if (blocks.length) {
    const passed = votes.filter((v) => v.verdict === 'pass').map((v) => v.role);
    return {
      decision: 'blocked',
      reasons: [...blocks.map((b) => `${b.role} blocked it`), ...passed.map((r) => `${r} passed it, but a block wins`)],
    };
  }
  const unclear = votes.filter((v) => !VERDICTS.includes(v.verdict));
  const revise = votes.filter((v) => v.verdict === 'revise');
  if (unclear.length || revise.length) {
    return {
      decision: 'owner-review',
      reasons: [...revise.map((r) => `${r.role} still asks for changes`), ...unclear.map((u) => `${u.role} gave no clear verdict`)],
    };
  }
  return { decision: 'ready-for-owner-review', reasons: ['No reviewer objected. The owner still decides.'] };
}

const safeText = (error) => String(error?.message ?? error).slice(0, 200);

async function withRetry(fn) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      if (error?.transient !== true || attempt >= MAX_RETRIES) throw error;
    }
  }
}

// Runs the whole task. Returns a report; throws only for bad setup or no approval.
// A runner counts as live (real agents, possible cost) unless it declares itself
// offline with runner.offline === true. A live runner needs the owner's approval
// of the exact task and order before any agent is called; anything but true
// means no. There is no standing approval: every run asks again.
export async function run({ task, brief, leads, runner, approve, maxRevisions = MAX_REVISIONS } = {}) {
  if (typeof runner !== 'function') throw new IntelError('A runner function is needed.');
  if (!Number.isInteger(maxRevisions) || maxRevisions < 0 || maxRevisions > MAX_REVISIONS) {
    throw new IntelError(`maxRevisions must be a whole number from 0 to ${MAX_REVISIONS}.`);
  }
  if (brief !== undefined) assertOk(validateResearchInput(brief), 'The brief');
  const order = plan(task);
  const live = runner.offline !== true;
  if (live) {
    let answer;
    try {
      answer = typeof approve === 'function' ? await approve({ task, order, allowed: { ...LOCKED } }) : undefined;
    } catch {
      answer = undefined;
    }
    if (answer !== true) throw new IntelError('Not approved. No agent ran.');
  }
  const state = { outputs: {}, status: {}, notes: [], calls: {} };

  const produce = async (id, revision) => {
    const payload = {
      inputs: pickInputs(id, { brief, leads, outputs: state.outputs }),
      revision,
      allowed: { ...LOCKED },
    };
    state.calls[id] = (state.calls[id] ?? 0) + 1;
    const out = await withRetry(() => runner(id, payload));
    const problem = checkOutput(id, out);
    if (problem) throw new IntelError(`${id} returned an invalid result: ${problem}`);
    return out;
  };

  const skip = (id, why) => {
    state.status[id] = 'skipped';
    state.notes.push(`${id} skipped: ${why}`);
  };

  for (const id of order) {
    const role = ROLES[id];
    const missing = role.needs.find((d) => !USABLE.has(state.status[d]));
    if (missing) {
      skip(id, `${missing} did not finish`);
      continue;
    }
    try {
      state.outputs[id] = await produce(id);
      state.status[id] = 'ok';
    } catch (error) {
      state.status[id] = 'failed';
      state.notes.push(`${id} failed: ${safeText(error)}`);
      continue;
    }
    if (role.reviews) {
      const target = role.reviews;
      let round = 0;
      while (state.outputs[id].verdict === 'revise' && round < maxRevisions) {
        round += 1;
        try {
          state.outputs[target] = await produce(target, { round, issues: state.outputs[id].issues ?? [] });
          state.outputs[id] = await produce(id, { round, issues: state.outputs[id].issues ?? [] });
        } catch (error) {
          state.status[target] = 'failed';
          state.notes.push(`${target} failed during revision ${round}: ${safeText(error)}`);
          break;
        }
      }
      const verdict = state.outputs[id].verdict;
      if (verdict === 'block') state.status[target] = 'blocked';
      if (verdict === 'revise' && state.status[target] === 'ok') state.status[target] = 'needs-owner-review';
    }
  }

  const privacy = privacyReview(state.outputs);
  const votes = [
    ...order.filter((id) => ROLES[id].reviews && state.outputs[id]).map((id) => ({ role: id, verdict: state.outputs[id].verdict })),
    { role: 'security-privacy', verdict: privacy.verdict },
  ];
  const result = resolve(votes);
  let decision = result.decision;
  const reasons = [...result.reasons, ...state.notes];
  const unfinished = Object.entries(state.status).filter(([, s]) => s !== 'ok');
  if (decision === 'ready-for-owner-review' && unfinished.length) {
    decision = 'owner-review';
    reasons.push(...unfinished.map(([id, s]) => `${id} is ${s}`));
  }
  return {
    task, order, status: state.status, outputs: state.outputs, notes: state.notes, calls: state.calls,
    privacy, decision, reasons, live, published: false,
  };
}
