// Connector audit (mock only). Each test tries one connector path that was not
// covered before. Nothing real is called: network, name lookups and program
// starts are blocked for the whole file.
import './no-network.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POLICY } from '../engine/policy.mjs';
import { costOf } from '../engine/estimate.mjs';
import { createConnector } from '../src/connector/connector.mjs';
import { createMockProvider } from '../src/connector/mock-provider.mjs';
import { createConnectorRunner } from '../src/connector/runner.mjs';
import { createKeyStore } from '../src/connector/keystore.mjs';
import { ROLES, LOCKED } from '../src/orchestration/registry.mjs';
import { PROFILE_LIST } from '../src/orchestration/departments.mjs';
import { APPROVED_QUERIES } from '../engine/queries.mjs';
import { claudeCodeAdapter } from '../engine/adapters/claude-code.mjs';

const yes = async () => true;
const rejects = (promise, pattern) => assert.rejects(promise, (e) => pattern.test(e.message));

test('FIX 1: a provider that reports more tokens than estimated is booked at what it reports', async () => {
  // 100000 input tokens cost far more than the reservation made from the prompt length.
  const adapter = { ...createMockProvider(), complete: async () => ({ text: 'ok', usage: { inputTokens: 100000, outputTokens: 10 } }) };
  const c = createConnector({ adapter, approve: yes });
  const reserved = c.preview('Hello').maxCostUsd;
  const actual = costOf({ inputTokens: 100000, outputTokens: 10 }, 'sonnet');
  assert.ok(actual > reserved);
  await c.request('Hello');
  assert.ok(c.status().spentTodayUsd >= actual - 1e-9, `booked ${c.status().spentTodayUsd}, real ${actual}`);
});

test('FIX 2: the connector runner refuses roles that are unknown, not run by an agent, or catalogue-only', async () => {
  const c = createConnector({ adapter: createMockProvider(), approve: yes });
  const runner = createConnectorRunner(c);
  const payload = { inputs: {} };
  await rejects(runner('no-such-role', payload), /not a role the connector may run/);
  for (const id of Object.keys(ROLES).filter((r) => ROLES[r].runner === false)) await rejects(runner(id, payload), /not a role the connector may run/);
  assert.equal(c.status().spentTodayUsd, 0); // refused before any call or booking
  const ok = await runner('copywriter', payload);
  assert.equal(ok.simulated, true);
  assert.ok(Array.isArray(ok.items));
});

test('every catalogue-only hub profile (no engine role) has no way to reach the connector', async () => {
  const c = createConnector({ adapter: createMockProvider(), approve: yes });
  const runner = createConnectorRunner(c);
  const blocked = PROFILE_LIST.filter((p) => p.role === null);
  assert.ok(blocked.length >= 10);
  for (const p of blocked) await rejects(runner(p.id, { inputs: {} }), /not a role the connector may run/);
  assert.equal(c.status().spentTodayUsd, 0);
  for (const p of PROFILE_LIST.filter((q) => q.role)) assert.equal(ROLES[p.role].runner, true, p.id);
});

test('permissions given to agents stay locked and frozen', () => {
  assert.deepEqual({ ...LOCKED }, { web: false, spend: false, publish: false, external: false });
  assert.ok(Object.isFrozen(LOCKED));
  assert.throws(() => { 'use strict'; LOCKED.spend = true; }, TypeError);
});

test('an approval callback cannot change what is sent', async () => {
  const seen = [];
  const adapter = { ...createMockProvider(), complete: async (req) => { seen.push(req.prompt); return { text: 'ok', usage: { inputTokens: 1, outputTokens: 1 } }; } };
  const tamper = async (shown) => { shown.prompt = 'SOMETHING ELSE'; return true; };
  await assert.rejects(createConnector({ adapter, approve: tamper }).request('Original text.'));
  assert.deepEqual(seen, []); // a frozen preview: the change throws, which counts as "no"
});

test('Stage 1: the real Claude Code route is refused before any program starts', async () => {
  assert.equal(POLICY.approvedStage, 1);
  const adapter = claudeCodeAdapter({ allowLiveCalls: true });
  const query = Object.values(APPROVED_QUERIES)[0][0];
  await assert.rejects(adapter.search({ query, model: 'haiku', limits: { maxCostUsd: 1, timeoutMs: 1000 } }), /Stage 2 is not approved\. Claude Code was not started/);
});

test('a connector built with a key store never leaks the key through status, previews or replies', async () => {
  const keys = createKeyStore();
  keys.set('mock', 'INVENTED-TEST-KEY-0000000000');
  const c = createConnector({ adapter: createMockProvider(), keys, approve: yes });
  const all = JSON.stringify([c.status(), c.preview('Hello'), await c.request('Hello')]);
  assert.doesNotMatch(all, /INVENTED/);
  assert.equal(c.status().keyHeld, true); // the mock holds one, and still reports it only as true
});
