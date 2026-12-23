// Delegation on top of the existing orchestrator.
//   1. Routing: task -> department -> agent (by role, skill, load and status).
//   2. A lead agent splits the task into sub-tasks for crew agents, with
//      dependencies. The split is checked (max depth, max fan-out, no loops).
//   3. The work is run through the engine's own run() with an OFFLINE runner, so
//      the engine's review loop, privacy check and decision rules all still apply.
//   4. Failure handling: a failed agent call is retried once; if it fails again
//      the agent is marked blocked and the failure is reported. Nothing is
//      silently dropped: every step ends up as ok, failed or skipped in the report.

import { plan, run as engineRun } from '../orchestration/orchestrator.mjs';
import { ROLES } from '../orchestration/registry.mjs';
import { describeTask } from '../orchestration/departments.mjs';
import { DelegationError, HubError, safeMessage } from './errors.mjs';

export const DEFAULT_LIMITS = Object.freeze({ maxDepth: 3, maxFanOut: 10, maxCalls: 40 });
export const HARD_LIMITS = Object.freeze({ maxDepth: 4, maxFanOut: 12, maxCalls: 60 });

// Which kind of model work each engine role is.
export const ROLE_TASK_CLASS = Object.freeze({
  intake: 'classify', 'market-research': 'reason', 'competitor-analysis': 'reason', 'meta-audience': 'reason',
  'lead-intelligence': 'classify', 'campaign-strategy': 'reason', challenge: 'reason', copywriter: 'draft',
  qa: 'classify', 'data-analyst': 'bulk-extract', reporting: 'summarize',
});

// ---- the split: [{ id, agent, parent?, dependsOn? }] ----
// parent: the sub-task that delegated this one (none = the lead itself).
export function checkSplit(subtasks, { maxDepth = DEFAULT_LIMITS.maxDepth, maxFanOut = DEFAULT_LIMITS.maxFanOut } = {}) {
  const problems = [];
  if (!Array.isArray(subtasks) || !subtasks.length) return { ok: false, problems: ['The split has no sub-tasks.'] };
  const byId = new Map();
  for (const s of subtasks) {
    if (s === null || typeof s !== 'object' || typeof s.id !== 'string' || !s.id) { problems.push('A sub-task needs an id.'); continue; }
    if (byId.has(s.id)) problems.push(`Sub-task ${s.id} appears twice.`);
    byId.set(s.id, s);
  }
  const fan = new Map();
  for (const s of byId.values()) {
    if (typeof s.agent !== 'string') problems.push(`Sub-task ${s.id} has no agent.`);
    for (const d of s.dependsOn ?? []) {
      if (d === s.id) problems.push(`Sub-task ${s.id} depends on itself.`);
      else if (!byId.has(d)) problems.push(`Sub-task ${s.id} depends on unknown sub-task ${d}.`);
    }
    if (s.parent !== undefined && !byId.has(s.parent)) problems.push(`Sub-task ${s.id} has unknown parent ${s.parent}.`);
    const key = s.parent ?? '(lead)';
    fan.set(key, (fan.get(key) ?? 0) + 1);
  }
  for (const [parent, n] of fan) if (n > maxFanOut) problems.push(`${parent} delegates to ${n} sub-tasks; the most allowed is ${maxFanOut}.`);

  // Loop guard: no cycle through dependsOn or through parents; depth = length of the parent chain.
  const edges = (s) => [...(s.dependsOn ?? []), ...(s.parent !== undefined ? [s.parent] : [])].filter((x) => byId.has(x));
  const state = new Map(); // 1 = on the path, 2 = done
  const visit = (id, trail) => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1) { problems.push(`Loop guard: ${[...trail, id].join(' -> ')} goes round in a circle.`); return; }
    state.set(id, 1);
    for (const next of edges(byId.get(id))) visit(next, [...trail, id]);
    state.set(id, 2);
  };
  for (const id of byId.keys()) visit(id, []);
  for (const s of byId.values()) {
    let depth = 1;
    const seen = new Set([s.id]);
    for (let p = s.parent; p !== undefined && byId.has(p) && !seen.has(p); p = byId.get(p).parent) { depth += 1; seen.add(p); }
    if (depth > maxDepth) problems.push(`Sub-task ${s.id} is ${depth} levels deep; the most allowed is ${maxDepth}.`);
  }
  return { ok: problems.length === 0, problems };
}

// How the lead splits an engine task: one sub-task per role, in plan order.
export function splitTask(task, assignment) {
  const order = plan(task);
  const chosen = new Set(order);
  return order.map((role) => ({
    id: role,
    agent: assignment[role],
    dependsOn: [...ROLES[role].needs, ...(ROLES[role].after ?? []).filter((d) => chosen.has(d))],
  }));
}

export function createOrchestration({ agents, runRole, emit = () => {} } = {}) {
  if (!agents || typeof runRole !== 'function') throw new HubError('Orchestration needs an agent registry and a runRole function.', 'BAD_CONFIG');

  // task -> department -> agent. Nothing runs; this only says who would do what.
  function routeTask(task, { skill } = {}) {
    const described = describeTask(task); // throws for an unknown task
    const assignments = [];
    const unassigned = [];
    for (const step of described.steps) {
      const agent = agents.pick({ role: step.role, department: step.department ?? undefined, skill });
      if (agent) assignments.push({ role: step.role, department: agent.department, agent: agent.id });
      else unassigned.push({ role: step.role, department: step.department, reason: `No agent that can run ${step.role} is free (blocked, locked or missing).` });
    }
    return { task, departments: described.departments, assignments, unassigned };
  }

  async function delegate({ lead = 'chief-orchestrator', task, brief, leads, assign = {}, limits = {}, skill } = {}) {
    const leadAgent = agents.get(lead);
    if (!leadAgent.lead) throw new DelegationError(`${lead} is not a lead agent.`);
    const leadStatus = agents.status(lead);
    if (['blocked', 'locked', 'catalogue-only'].includes(leadStatus.state)) throw new DelegationError(`The lead ${lead} is ${leadStatus.state}: ${leadStatus.reason}`);
    const lim = { ...DEFAULT_LIMITS, ...limits };
    for (const k of Object.keys(lim)) {
      if (!Number.isInteger(lim[k]) || lim[k] < 1 || lim[k] > HARD_LIMITS[k]) throw new DelegationError(`${k} must be a whole number from 1 to ${HARD_LIMITS[k]}.`);
    }

    const routed = routeTask(task, { skill });
    const assignment = Object.fromEntries(routed.assignments.map((a) => [a.role, a.agent]));
    for (const [role, id] of Object.entries(assign)) { // the owner may pin an agent to a role
      const a = agents.get(id);
      if (a.role !== role || !agents.canRun(id)) throw new DelegationError(`${id} cannot be given the role ${role}.`);
      assignment[role] = id;
    }
    if (routed.unassigned.length) {
      const missing = routed.unassigned.filter((u) => assignment[u.role] === undefined);
      if (missing.length) throw new DelegationError(`Not every step has an agent: ${missing.map((m) => m.reason).join(' ')}`, missing);
    }
    const split = splitTask(task, assignment);
    const checked = checkSplit(split, lim);
    if (!checked.ok) throw new DelegationError(`The split was refused: ${checked.problems.join(' ')}`, checked.problems);

    emit({ type: 'delegation.start', lead, task, steps: split.length });
    let calls = 0;
    const attempts = {};
    const failures = [];
    const runner = async (role, payload) => {
      calls += 1;
      if (calls > lim.maxCalls) throw new DelegationError(`Loop guard: more than ${lim.maxCalls} agent calls in one delegation.`);
      const id = assignment[role];
      if (id === undefined) throw new DelegationError(`No agent is assigned to ${role}.`);
      if (!agents.canRun(id)) throw new DelegationError(`${id} cannot run now (${agents.status(id).state}).`);
      agents.setWorking(id, true);
      try {
        let lastError;
        for (let attempt = 1; attempt <= 2; attempt += 1) { // run, then retry once
          attempts[role] = (attempts[role] ?? 0) + 1;
          try {
            const out = await runRole(role, payload, { agent: id });
            agents.record(id, true, `${role} finished`);
            emit({ type: 'agent.ok', agent: id, role });
            return out;
          } catch (error) {
            lastError = error;
            emit({ type: 'agent.attempt-failed', agent: id, role, attempt, reason: safeMessage(error) });
          }
        }
        const reason = safeMessage(lastError);
        agents.record(id, false, reason);
        agents.markBlocked(id, `${role} failed twice: ${reason}`);
        failures.push({ agent: id, role, reason });
        throw lastError;
      } finally {
        agents.setWorking(id, false);
      }
    };
    runner.offline = true; // the hub's runner only reaches the mock provider

    const engine = await engineRun({ task, brief, leads, runner });
    const results = engine.order.map((role) => ({
      role, agent: assignment[role], status: engine.status[role] ?? 'skipped',
      attempts: attempts[role] ?? 0,
      reason: engine.status[role] === 'ok' ? null : (failures.find((f) => f.role === role)?.reason
        ?? engine.notes.find((n) => n.startsWith(`${role} `)) ?? 'Did not run.'),
    }));
    const blockedAgents = [...new Set(failures.map((f) => f.agent))];
    emit({ type: 'delegation.end', lead, task, decision: engine.decision, failures: failures.length });
    return {
      task, lead, split, assignments: assignment, results, failures, blockedAgents,
      decision: engine.decision, reasons: engine.reasons, notes: engine.notes,
      outputs: engine.outputs, privacy: engine.privacy, calls: engine.calls,
      live: false, published: false,
    };
  }

  return Object.freeze({ routeTask, delegate, checkSplit });
}
