// Platform modules: projects, agents, tasks, permissions, connections, activity.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openStore } from '../src/store/store.mjs';
import { projects, agents, tasks, permissions, connections, activity, PlatformError } from '../src/platform/index.mjs';

let tick = 0;
const now = () => new Date(Date.UTC(2026, 11, 14, 9, 0, 0) + (tick++) * 1000).toISOString();
const fresh = () => { const s = openStore(':memory:', { now }); return { s, p: projects.create(s, 'Invented project') }; };
const code = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof PlatformError, `expected PlatformError, got ${e}`); return e.code; } assert.fail('expected an error'); };

test('projects: update name and description with validation, audited, archived is read-only', () => {
  const { s, p } = fresh();
  const updated = projects.update(s, p, { name: 'New name', description: 'Plain words about the work.' });
  assert.equal(updated.name, 'New name');
  assert.equal(updated.description, 'Plain words about the work.');
  assert.equal(code(() => projects.update(s, p, {})), 'invalid_input');
  assert.equal(code(() => projects.update(s, p, { name: '' })), 'invalid_input');
  assert.equal(code(() => projects.update(s, p, { name: 'x'.repeat(121) })), 'invalid_input');
  assert.equal(code(() => projects.update(s, p, { name: 'Call 01001234567' })), 'invalid_input');
  assert.equal(code(() => projects.update(s, p, { description: 'mail me a@b.org' })), 'invalid_input');
  assert.equal(code(() => projects.update(s, p, { name: 42 })), 'invalid_input');
  assert.equal(code(() => projects.update(s, 'missing', { name: 'x' })), 'not_found');
  assert.equal(projects.get(s, p).name, 'New name');
  s.setArchived(p, true);
  assert.equal(code(() => projects.update(s, p, { name: 'Again' })), 'store_error');
  assert.equal(s.verifyAudit().ok, true);
  s.close();
});

test('agents: register, update, status, list, retire', () => {
  const { s, p } = fresh();
  const a = agents.register(s, { projectId: p, name: 'Writer', role: 'Copy', department: 'Writing Studio', config: { tone: 'plain' } });
  assert.equal(agents.get(s, a).status, 'idle');
  const shared = agents.register(s, { name: 'Shared', role: 'Helper', department: 'Strategy' });
  assert.deepEqual(agents.list(s, { projectId: p }).map((x) => x.id).sort(), [a, shared].sort());
  assert.equal(agents.update(s, a, { role: 'Editor' }).role, 'Editor');
  assert.equal(agents.setStatus(s, a, 'active').status, 'active');
  assert.equal(code(() => agents.setStatus(s, a, 'flying')), 'invalid_input');
  assert.equal(code(() => agents.setStatus(s, a, 'retired')), 'invalid_input');
  assert.equal(code(() => agents.register(s, { projectId: p, name: 'X', role: 'r', department: 'd', config: { apiKey: 'test-key-not-real-0001' } })), 'invalid_input');
  assert.equal(code(() => agents.register(s, { projectId: p, name: 'X', role: 'r', department: 'd', config: { note: 'sk-INVENTEDTESTVALUE0000' } })), 'invalid_input');
  assert.equal(code(() => agents.register(s, { projectId: 'missing', name: 'X', role: 'r', department: 'd' })), 'not_found');
  assert.equal(code(() => agents.register(s, { projectId: p, name: '', role: 'r', department: 'd' })), 'invalid_input');
  // retire is refused while an open task is assigned
  const t = tasks.create(s, { projectId: p, title: 'Write', agentId: a });
  assert.equal(code(() => agents.retire(s, a)), 'agent_has_open_tasks');
  tasks.assign(s, t, { assignee: 'Sam' });
  assert.equal(agents.retire(s, a).status, 'retired');
  assert.equal(agents.list(s, { projectId: p }).some((x) => x.id === a), false);
  assert.equal(agents.list(s, { projectId: p, includeRetired: true }).some((x) => x.id === a), true);
  assert.equal(code(() => agents.update(s, a, { name: 'Z' })), 'agent_retired');
  assert.equal(code(() => agents.setStatus(s, a, 'idle')), 'agent_retired');
  assert.equal(code(() => agents.retire(s, a)), 'agent_retired');
  assert.equal(s.verifyAudit().ok, true);
  s.close();
});

test('tasks: create, assign to an agent or a person (not both), validation', () => {
  const { s, p } = fresh();
  const a = agents.register(s, { projectId: p, name: 'A', role: 'r', department: 'd' });
  const other = projects.create(s, 'Other project');
  const foreign = agents.register(s, { projectId: other, name: 'F', role: 'r', department: 'd' });
  const t = tasks.create(s, { projectId: p, title: 'Plan', description: 'steps', priority: 'high', dueDate: '2026-12-31' });
  assert.equal(tasks.get(s, t).status, 'todo');
  assert.equal(tasks.assign(s, t, { agentId: a }).agentId, a);
  const person = tasks.assign(s, t, { assignee: 'Sam' });
  assert.equal(person.assignee, 'Sam');
  assert.equal(person.agentId, null); // giving it to a person takes it from the agent
  assert.equal(code(() => tasks.assign(s, t, { agentId: a, assignee: 'Sam' })), 'invalid_input');
  assert.equal(code(() => tasks.assign(s, t, { agentId: foreign })), 'agent_other_project');
  assert.equal(code(() => tasks.assign(s, t, { agentId: 'missing' })), 'not_found');
  assert.equal(tasks.assign(s, t, {}).assignee, null);
  assert.equal(code(() => tasks.create(s, { projectId: p, title: 'x', agentId: a, assignee: 'Sam' })), 'invalid_input');
  assert.equal(code(() => tasks.create(s, { projectId: p, title: '' })), 'invalid_input');
  assert.equal(code(() => tasks.create(s, { projectId: p, title: 'x', priority: 'urgent' })), 'invalid_input');
  assert.equal(code(() => tasks.create(s, { projectId: p, title: 'x', dueDate: '2026-02-30' })), 'invalid_input');
  assert.equal(code(() => tasks.create(s, { projectId: p, title: 'x', dueDate: 'tomorrow' })), 'invalid_input');
  assert.equal(code(() => tasks.create(s, { projectId: 'missing', title: 'x' })), 'not_found');
  assert.equal(code(() => tasks.create(s, { projectId: p, title: 'x', assignee: 'call 01001234567' })), 'invalid_input');
  s.close();
});

test('tasks: only the allowed status moves work (every pair is checked)', () => {
  const { s, p } = fresh();
  const all = ['todo', 'in_progress', 'blocked', 'review', 'done'];
  // Reach each start status with legal moves only.
  const path = { todo: [], in_progress: ['in_progress'], blocked: ['blocked'], review: ['in_progress', 'review'], done: ['in_progress', 'review', 'done'] };
  for (const from of all) {
    for (const to of all) {
      const t = tasks.create(s, { projectId: p, title: `${from} to ${to}` });
      for (const step of path[from]) tasks.setStatus(s, t, step);
      assert.equal(tasks.get(s, t).status, from);
      if (tasks.ALLOWED_MOVES[from].includes(to)) assert.equal(tasks.setStatus(s, t, to).status, to, `${from}->${to}`);
      else assert.equal(code(() => tasks.setStatus(s, t, to)), 'illegal_task_move', `${from}->${to}`);
    }
  }
  assert.equal(code(() => tasks.setStatus(s, tasks.create(s, { projectId: p, title: 'x' }), 'finished')), 'invalid_input');
  s.close();
});

test('tasks: list with filters and per-status counts', () => {
  const { s, p } = fresh();
  const a = agents.register(s, { projectId: p, name: 'A', role: 'r', department: 'd' });
  const t1 = tasks.create(s, { projectId: p, title: 'One', agentId: a, priority: 'high' });
  const t2 = tasks.create(s, { projectId: p, title: 'Two', assignee: 'Sam' });
  tasks.create(s, { projectId: p, title: 'Three' });
  tasks.setStatus(s, t2, 'in_progress');
  assert.equal(tasks.list(s, p).length, 3);
  assert.deepEqual(tasks.list(s, p, { status: 'in_progress' }).map((t) => t.id), [t2]);
  assert.deepEqual(tasks.list(s, p, { agentId: a }).map((t) => t.id), [t1]);
  assert.deepEqual(tasks.list(s, p, { assignee: 'Sam' }).map((t) => t.id), [t2]);
  assert.deepEqual(tasks.list(s, p, { priority: 'high' }).map((t) => t.id), [t1]);
  assert.deepEqual(tasks.summary(s, p), { total: 3, byStatus: { todo: 2, in_progress: 1, blocked: 0, review: 0, done: 0 } });
  const other = projects.create(s, 'Other');
  assert.equal(tasks.list(s, other).length, 0); // projects stay separate
  assert.equal(code(() => tasks.list(s, p, { status: 'nope' })), 'invalid_input');
  assert.equal(code(() => tasks.summary(s, 'missing')), 'not_found');
  s.close();
});

test('permissions: default deny, each change audited, assertCanPublish', () => {
  const { s, p } = fresh();
  assert.equal(permissions.isAllowed(s, p, 'meta'), false);
  assert.equal(code(() => permissions.assertCanPublish(s, p, 'meta')), 'publish_not_allowed');
  permissions.setAllowed(s, p, 'meta', true);
  assert.equal(permissions.assertCanPublish(s, p, 'Meta'), true);
  assert.equal(code(() => permissions.assertCanPublish(s, p, 'google')), 'publish_not_allowed');
  permissions.setAllowed(s, p, 'meta', false);
  assert.equal(code(() => permissions.assertCanPublish(s, p, 'meta')), 'publish_not_allowed');
  assert.equal(code(() => permissions.setAllowed(s, p, 'meta', 'yes')), 'invalid_input');
  assert.equal(code(() => permissions.setAllowed(s, p, 'bad channel!', true)), 'invalid_input');
  assert.equal(code(() => permissions.setAllowed(s, 'missing', 'meta', true)), 'not_found');
  assert.deepEqual(permissions.list(s, p).map((x) => [x.channel, x.allowed]), [['meta', false]]);
  assert.equal(s.listAudit({ projectId: p }).filter((a) => a.action === 'permission.set').length, 2);
  s.setArchived(p, true);
  assert.equal(code(() => permissions.assertCanPublish(s, p, 'meta')), 'project_archived');
  s.close();
});

test('connections: link and unlink a tool, links only', () => {
  const { s, p } = fresh();
  assert.deepEqual(connections.list(s, p), []);
  connections.link(s, p, 'Meta-Ads');
  connections.link(s, p, 'metricool');
  assert.deepEqual(connections.list(s, p).map((c) => c.serviceId), ['meta-ads', 'metricool']);
  connections.unlink(s, p, 'metricool');
  assert.deepEqual(connections.list(s, p).map((c) => c.serviceId), ['meta-ads']);
  assert.equal(connections.list(s, p, { includeUnlinked: true }).length, 2);
  assert.equal(code(() => connections.link(s, p, 'has space')), 'invalid_input');
  assert.equal(code(() => connections.link(s, p, 'sk-INVENTEDTESTVALUE0000 key')), 'invalid_input');
  assert.equal(code(() => connections.link(s, 'missing', 'x1')), 'not_found');
  s.close();
});

test('activity: plain English from the audit log, newest first, no raw detail or secrets', () => {
  const { s, p } = fresh();
  const other = projects.create(s, 'Other project');
  permissions.setAllowed(s, p, 'meta', true);
  const t = tasks.create(s, { projectId: p, title: 'Write the plan' });
  tasks.setStatus(s, t, 'in_progress');
  connections.link(s, p, 'metricool');
  tasks.create(s, { projectId: other, title: 'Not for this project' });
  s.audit('system', 'weird.future.event', p, { token: 'test-key-not-real-0001', note: 'a@b.org' });
  const feed = activity.listActivity(s, p, 50);
  assert.equal(feed[0].action, 'weird.future.event');
  assert.match(feed[0].text, /Something happened/);
  assert.ok(feed.some((f) => f.text === 'Task "Write the plan" moved from todo to in_progress.'));
  assert.ok(feed.some((f) => f.text === 'Publishing to "meta" is now allowed.'));
  assert.ok(feed.some((f) => /metricool/.test(f.text)));
  assert.ok(!feed.some((f) => /Not for this project/.test(f.text)));
  const all = feed.map((f) => f.text).join("\n");
  assert.ok(!/test-key-not-real|a@b\.org|\{|detail/.test(all));
  assert.equal(activity.listActivity(s, p, 2).length, 2);
  assert.equal(code(() => activity.listActivity(s, 'missing')), 'not_found');
  assert.equal(s.verifyAudit().ok, true);
  s.close();
});

test('every operation keeps the audit chain and the database healthy', () => {
  const { s, p } = fresh();
  const a = agents.register(s, { projectId: p, name: 'A', role: 'r', department: 'd' });
  const t = tasks.create(s, { projectId: p, title: 'T', agentId: a });
  tasks.setStatus(s, t, 'in_progress');
  permissions.setAllowed(s, p, 'meta', true);
  connections.link(s, p, 'tool-x');
  projects.update(s, p, { description: 'ok' });
  assert.equal(s.integrity(), true);
  assert.equal(s.verifyAudit().ok, true);
  s.close();
});
