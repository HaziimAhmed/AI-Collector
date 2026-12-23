// AI Hub: agents, routing, delegation, loop guard and failure handling (mock provider only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHub } from '../src/hub/index.mjs';
import { checkSplit, splitTask } from '../src/hub/orchestration.mjs';
import { createAgentRegistry } from '../src/hub/agents.mjs';
import { DelegationError, HubError } from '../src/hub/errors.mjs';
import { PROFILE_LIST } from '../src/orchestration/departments.mjs';
import { LOCKED, ROLES } from '../src/orchestration/registry.mjs';
import { plan } from '../src/orchestration/orchestrator.mjs';
import { input } from './fixtures/intel-synthetic.mjs';

const roleOf = (prompt) => /^Role: ([a-z-]+)\./.exec(prompt)?.[1];

test('registerAgent: validation, catalogue profiles, locked permissions', () => {
  const agents = createAgentRegistry();
  assert.throws(() => agents.register({ id: 'Bad Id', name: 'x', role: 'intake', department: 'marketing' }), HubError);
  assert.throws(() => agents.register({ id: 'a1', name: 'x', role: 'no-such-role' }), /not an engine role/);
  assert.throws(() => agents.register({ id: 'a1', name: 'x', role: 'code-review' }), /No agent runs the role|platform/);
  assert.throws(() => agents.register({ id: 'a1', name: 'x', role: 'intake', profile: 'seo' }), /exactly one/);
  assert.throws(() => agents.register({ id: 'a1', name: 'x', profile: 'not-a-profile' }), /not a catalogue profile/);
  assert.throws(() => agents.register({ id: 'a1', name: 'x', role: 'intake', department: 'nowhere' }), /Unknown department/);
  assert.throws(() => agents.register({ id: 'a1', name: 'x', profile: 'seo', department: 'writing' }), /belongs to marketing/);
  assert.throws(() => agents.register({ id: 'a1', name: 'x', role: 'intake', department: 'marketing', permissions: { ...LOCKED, spend: true } }), /cannot set its own permissions/);
  assert.throws(() => agents.register({ id: 'intake', name: 'dup', role: 'intake', department: 'marketing' }), /already registered/);
  // Allowed: a second worker for a real role, locked permissions given explicitly.
  const ok = agents.register({ id: 'intake-two', name: 'Second intake', role: 'intake', department: 'marketing', skills: ['summarize-brief'], permissions: { ...LOCKED } });
  assert.deepEqual({ ...ok.permissions }, LOCKED);
  assert.equal(agents.status('intake-two').state, 'idle');
  // A catalogue profile registers, but only as catalogue-only.
  const seo = agents.get('seo');
  assert.equal(seo.role, null);
  assert.equal(agents.status('seo').state, 'catalogue-only');
  assert.ok(agents.status('seo').reason);
  // An agent that needs live AI is locked.
  agents.register({ id: 'live-agent', name: 'Needs live', role: 'copywriter', department: 'writing', needsLive: true });
  assert.equal(agents.status('live-agent').state, 'locked');
  assert.equal(agents.canRun('live-agent'), false);
});

test('every catalogue profile is registered, never runs, and media generation shows as locked', () => {
  const hub = createHub();
  const rows = hub.agents.list();
  for (const p of PROFILE_LIST) assert.ok(rows.some((a) => a.id === p.id), p.id);
  const runnableRoles = Object.entries(ROLES).filter(([, r]) => r.runner === true).map(([id]) => id);
  for (const a of rows) {
    if (a.role === null) assert.equal(hub.agents.canRun(a.id), false, a.id);
    else assert.ok(runnableRoles.includes(a.role));
    assert.deepEqual({ ...a.permissions }, LOCKED);
  }
  assert.equal(hub.agents.status('image-generation').state, 'locked');
  assert.equal(hub.agents.status('seo').state, 'catalogue-only');
  assert.equal(hub.agents.pick({ role: 'intake' }).id, 'intake');
  assert.equal(hub.agents.pick({ role: 'chief-orchestrator' }), null);
});

test('a permission grant is only data: it needs an approval record and grants nothing', () => {
  const hub = createHub();
  const g = hub.agents.requestGrant('copywriter', 'publish', 'I want to post captions');
  assert.equal(g.approval, null);
  assert.equal(g.effective, false);
  assert.throws(() => hub.agents.requestGrant('copywriter', 'telepathy'), /Unknown permission/);
  const withApproval = hub.agents.attachApproval(g.requestId, { owner: 'owner', at: '2026-12-14T10:00:00Z' });
  assert.equal(withApproval.effective, false); // still nothing is granted
  assert.deepEqual(hub.agents.effectivePermissions('copywriter'), LOCKED);
  assert.deepEqual(hub.status().agents.find((a) => a.id === 'copywriter').permissions, LOCKED);
});

test('routing: task -> department -> agent, using role, skill, load and status', () => {
  const hub = createHub();
  const r = hub.routeTask('lead-review');
  assert.deepEqual(r.assignments.map((a) => a.role), ['lead-intelligence', 'data-analyst', 'reporting']);
  assert.deepEqual(r.assignments.map((a) => a.department), ['marketing', 'strategy', 'marketing']);
  assert.equal(r.unassigned.length, 0);
  // Two agents for one role: the skill match wins, then the lower load, then the id.
  hub.registerAgent({ id: 'analyst-b', name: 'Analyst B', role: 'data-analyst', department: 'strategy' });
  hub.registerAgent({ id: 'analyst-a', name: 'Analyst A', role: 'data-analyst', department: 'strategy', skills: ['draft-caption'] });
  assert.equal(hub.agents.pick({ role: 'data-analyst', skill: 'draft-caption' }).id, 'analyst-a');
  assert.equal(hub.agents.pick({ role: 'data-analyst' }).id, 'analyst-a'); // ties on load: the id decides
  hub.agents.setWorking('analyst-a', true);
  assert.equal(hub.agents.pick({ role: 'data-analyst' }).id, 'analyst-b'); // lower load
  hub.agents.setWorking('analyst-a', false);
  hub.agents.markBlocked('analyst-a', 'test');
  assert.equal(hub.agents.pick({ role: 'data-analyst', skill: 'draft-caption' }).id, 'analyst-b'); // blocked is skipped
  assert.throws(() => hub.routeTask('no-such-task'), /Unknown task/);
});

test('delegation: the lead splits the task, crew run in dependency order through the existing run()', async () => {
  const order = [];
  const hub = createHub({ mock: { reply: (prompt) => { order.push(roleOf(prompt)); return 'ok text'; } } });
  const report = await hub.delegate({ task: 'audience-plan', brief: input() });
  assert.deepEqual(order, plan('audience-plan'));
  assert.equal(report.decision, 'ready-for-owner-review');
  assert.equal(report.live, false);
  assert.equal(report.published, false);
  assert.deepEqual(report.results.map((x) => x.status), report.results.map(() => 'ok'));
  // Each step ran after everything it depends on.
  const pos = (role) => order.indexOf(role);
  for (const s of report.split) for (const d of s.dependsOn) assert.ok(pos(d) < pos(s.id), `${d} before ${s.id}`);
  assert.equal(hubState(hub, 'copywriter'), 'idle');
  assert.equal(hub.agents.status('copywriter').lastResult.ok, true);
  assert.equal(report.failures.length, 0);
});

const hubState = (hub, id) => hub.agents.status(id).state;

test('loop guard: cycles, too much depth and too much fan-out are refused', async () => {
  const a = (id, extra = {}) => ({ id, agent: 'intake', ...extra });
  assert.equal(checkSplit([a('x'), a('y', { dependsOn: ['x'] })]).ok, true);
  const cycle = checkSplit([a('x', { dependsOn: ['y'] }), a('y', { dependsOn: ['x'] })]);
  assert.equal(cycle.ok, false);
  assert.match(cycle.problems.join(' '), /Loop guard/);
  assert.match(checkSplit([a('x', { dependsOn: ['x'] })]).problems.join(' '), /itself/);
  assert.match(checkSplit([a('x', { parent: 'y' }), a('y', { parent: 'x' })]).problems.join(' '), /Loop guard/);
  assert.match(checkSplit([a('x', { dependsOn: ['ghost'] })]).problems.join(' '), /unknown sub-task/);
  const deep = [a('d1'), a('d2', { parent: 'd1' }), a('d3', { parent: 'd2' }), a('d4', { parent: 'd3' })];
  assert.match(checkSplit(deep, { maxDepth: 3 }).problems.join(' '), /4 levels deep/);
  assert.equal(checkSplit(deep, { maxDepth: 4 }).ok, true);
  const wide = Array.from({ length: 5 }, (_, i) => a(`w${i}`));
  assert.match(checkSplit(wide, { maxFanOut: 4 }).problems.join(' '), /delegates to 5/);

  const hub = createHub();
  await assert.rejects(hub.delegate({ task: 'audience-plan', brief: input(), limits: { maxFanOut: 3 } }), (e) => e instanceof DelegationError && /most allowed is 3/.test(e.message));
  await assert.rejects(hub.delegate({ task: 'lead-review', limits: { maxDepth: 99 } }), /maxDepth must be/);
  // The automatic split of a real task is itself loop-free.
  assert.equal(checkSplit(splitTask('audience-plan', Object.fromEntries(plan('audience-plan').map((r) => [r, 'x'])))).ok, true);
});

test('loop guard: a run that makes too many agent calls is stopped and reported', async () => {
  const hub = createHub();
  const report = await hub.delegate({ task: 'lead-review', limits: { maxCalls: 2 } });
  assert.deepEqual(report.results.map((r) => r.status), ['ok', 'ok', 'failed']);
  assert.match(report.results[2].reason, /Loop guard/);
  assert.equal(report.decision, 'owner-review');
});

test('a failing agent is retried once, then marked blocked and reported; nothing is dropped', async () => {
  let calls = 0;
  const hub = createHub({ mock: { reply: (prompt) => { if (roleOf(prompt) === 'data-analyst') { calls += 1; throw new Error('the model fell over'); } return 'fine'; } } });
  const report = await hub.delegate({ task: 'lead-review' });
  assert.equal(calls, 2, 'one try and one retry');
  const bad = report.results.find((r) => r.role === 'data-analyst');
  assert.equal(bad.status, 'failed');
  assert.equal(bad.attempts, 2);
  assert.match(bad.reason, /fell over|provider failed/);
  assert.equal(report.failures.length, 1);
  assert.deepEqual(report.blockedAgents, ['data-analyst']);
  assert.equal(hub.agents.status('data-analyst').state, 'blocked');
  assert.equal(hub.agents.status('data-analyst').lastResult.ok, false);
  assert.equal(report.results.length, plan('lead-review').length); // every step is accounted for
  assert.equal(report.decision, 'owner-review');
  // A blocked agent is not used again until the owner clears it.
  await assert.rejects(hub.delegate({ task: 'lead-review' }), /Not every step has an agent/);
  hub.agents.unblock('data-analyst');
  assert.equal(hub.agents.status('data-analyst').state, 'idle');
  assert.equal(hub.status().agents.find((a) => a.id === 'data-analyst').status, 'MOCK');
});

test('a step that fails once but works on the retry is ok', async () => {
  let first = true;
  const hub = createHub({ mock: { reply: (prompt) => { if (roleOf(prompt) === 'lead-intelligence' && first) { first = false; throw new Error('blip'); } return 'fine'; } } });
  const report = await hub.delegate({ task: 'lead-review' });
  const r = report.results.find((x) => x.role === 'lead-intelligence');
  assert.equal(r.status, 'ok');
  assert.equal(r.attempts, 2);
  assert.equal(hub.agents.status('lead-quality').state, 'idle');
  assert.equal(report.failures.length, 0);
});

test('catalogue agents never run, even when the owner pins one to a role', async () => {
  const seen = [];
  const hub = createHub({ mock: { reply: (prompt) => { seen.push(roleOf(prompt)); return 'fine'; } } });
  await assert.rejects(hub.delegate({ task: 'lead-review', assign: { 'data-analyst': 'seo' } }), /cannot be given the role/);
  await assert.rejects(hub.delegate({ lead: 'seo', task: 'lead-review' }), /not a lead agent/);
  await assert.rejects(hub.delegate({ lead: 'intake', task: 'lead-review' }), /not a lead agent/);
  assert.equal(seen.length, 0, 'the model was never called');
  const report = await hub.delegate({ task: 'lead-review' });
  const catalogueIds = new Set(hub.agents.list().filter((a) => a.role === null).map((a) => a.id));
  for (const id of Object.values(report.assignments)) assert.ok(!catalogueIds.has(id), id);
});
