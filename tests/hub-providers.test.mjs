// AI Hub: providers, tools and routing, checked offline with the mock only (final round).
// "Provider" = a connector adapter; "tool" = a hub profile (department agent); routing =
// profile -> engine role -> connector runner -> adapter. Nothing real is called.
import './no-network.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POLICY } from '../engine/policy.mjs';
import { assertAdapter, ADAPTER_KINDS } from '../src/connector/adapter.mjs';
import { createConnector } from '../src/connector/connector.mjs';
import { createMockProvider } from '../src/connector/mock-provider.mjs';
import { createConnectorRunner } from '../src/connector/runner.mjs';
import { createKeyStore } from '../src/connector/keystore.mjs';
import { ALLOWED_HOSTS } from '../src/connector/outbound.mjs';
import { ROLES, TASKS } from '../src/orchestration/registry.mjs';
import { PROFILE_LIST, DEPARTMENTS, catalogue, describeProfile, describeTask, checkDepartments } from '../src/orchestration/departments.mjs';

const yes = async () => true;
const liveAdapter = { id: 'invented-live', kind: 'live', model: 'sonnet', endpoint: 'https://api.invented.test/v1', complete: async () => ({ text: 'never', usage: { inputTokens: 1, outputTokens: 1 } }) };

test('providers: the adapter interface registers the mock, and only mock or live kinds exist', () => {
  assert.deepEqual([...ADAPTER_KINDS], ['mock', 'live']);
  const mock = assertAdapter(createMockProvider());
  assert.equal(mock.kind, 'mock');
  assert.equal(mock.endpoint, null);
  assert.throws(() => assertAdapter({ ...createMockProvider(), model: 'no-such-model' }), /no known price/);
  assert.throws(() => assertAdapter({ ...createMockProvider(), endpoint: 'https://x.test' }), /mock adapter must have no endpoint/);
  assert.throws(() => assertAdapter({ ...liveAdapter, endpoint: 'http://plain.test' }), /https endpoint/);
});

test('providers: no live provider can be configured at Stage 1, even with a well-formed adapter and a key', () => {
  assert.equal(POLICY.approvedStage, 1);
  assert.equal(ALLOWED_HOSTS.length, 0);
  const keys = createKeyStore();
  keys.set?.('invented-live', 'sk-INVENTED-not-a-real-key-000000');
  assert.throws(() => createConnector({ adapter: liveAdapter, keys, approve: yes }), /locked: Stage 2 is not approved/);
});

test('tools: every hub profile is registered once, discoverable in the catalogue, and the map checks clean', () => {
  assert.deepEqual(checkDepartments(), []);
  const cat = catalogue();
  assert.equal(cat.live, false);
  assert.equal(cat.totals.profiles, PROFILE_LIST.length);
  assert.equal(cat.totals.departments, Object.keys(DEPARTMENTS).length);
  const listed = cat.departments.flatMap((d) => d.profiles.map((p) => p.id));
  assert.deepEqual([...listed].sort(), PROFILE_LIST.map((p) => p.id).sort());
  for (const p of PROFILE_LIST) {
    const d = describeProfile(p.id);
    assert.deepEqual(d.permissions, { web: false, spend: false, publish: false, external: false }, p.id);
    assert.ok(['runnable', 'catalogue'].includes(d.status), p.id); // never 'operational' or 'live'
    if (!d.runnable) assert.ok(d.reason && d.tasks.length === 0, p.id);
  }
  assert.equal(cat.totals.runnable + cat.totals.catalogue, cat.totals.profiles);
});

test('routing: every runnable profile reaches the provider through its engine role, and the reply is simulated', async () => {
  const sent = [];
  const adapter = { ...createMockProvider(), complete: async (req) => { sent.push(req.prompt); return createMockProvider().complete(req); } };
  const run = createConnectorRunner(createConnector({ adapter, approve: yes }));
  const runnable = PROFILE_LIST.filter((p) => describeProfile(p.id).runnable);
  assert.ok(runnable.length > 0);
  for (const p of runnable) {
    const out = await run(p.role, { inputs: { brief: 'Invented brief for a test.' } });
    assert.equal(out.simulated, true, p.id);
    assert.equal(out.type, ROLES[p.role].outputType, p.id);
  }
  assert.equal(sent.length, runnable.length);
  assert.ok(sent.every((s, i) => s.startsWith(`Role: ${runnable[i].role}.`)));
});

test('routing: catalogue-only profiles and platform roles never reach the provider', async () => {
  let calls = 0;
  const adapter = { ...createMockProvider(), complete: async (req) => { calls += 1; return createMockProvider().complete(req); } };
  const run = createConnectorRunner(createConnector({ adapter, approve: yes }));
  for (const p of PROFILE_LIST.filter((x) => !describeProfile(x.id).runnable)) {
    await assert.rejects(run(p.role ?? p.id, { inputs: {} }), /not a role the connector may run/, p.id);
  }
  for (const [id, role] of Object.entries(ROLES)) if (role.runner !== true) await assert.rejects(run(id, { inputs: {} }), /not a role/);
  assert.equal(calls, 0);
});

test('routing: every engine task maps each step to a department profile', () => {
  for (const task of Object.keys(TASKS)) {
    const t = describeTask(task);
    assert.ok(t.steps.length > 0, task);
    for (const s of t.steps) if (ROLES[s.role]?.runner === true) assert.ok(s.profile && s.department, `${task}: ${s.role}`);
  }
});
