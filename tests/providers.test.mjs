// Prepared live-provider architecture, tried with NO network: the network, name lookups and
// program starts are blocked for the whole file. The "fetch" given to adapters below is a
// local function that answers from memory; nothing leaves this process.
import './no-network.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { POLICY } from '../engine/policy.mjs';
import { createConnector } from '../src/connector/connector.mjs';
import { createKeyStore } from '../src/connector/keystore.mjs';
import { assertAdapter } from '../src/connector/adapter.mjs';
import { ALLOWED_HOSTS } from '../src/connector/outbound.mjs';
import { PROVIDERS, anthropicReply, anthropicRequest, catalogue, createLiveAdapter } from '../src/connector/providers.mjs';
import { RETRYABLE, createRateLimiter, waitFor, withRetry } from '../src/connector/retry.mjs';
import { createUsageLog } from '../src/connector/usage.mjs';

const reply = (status, body = {}, headers = {}) => ({ ok: status >= 200 && status < 300, status, headers: { get: (k) => headers[k.toLowerCase()] ?? null }, json: async () => body });
const noSleep = async () => {};

test('the catalogue: only providers with a priced model are ready', () => {
  const c = catalogue();
  assert.deepEqual(c.find((p) => p.id === 'anthropic').models, ['haiku', 'sonnet', 'opus']);
  assert.equal(c.find((p) => p.id === 'anthropic').ready, true);
  assert.equal(c.find((p) => p.id === 'openai').ready, false);
  assert.equal(c.find((p) => p.id === 'gemini').ready, false);
  for (const p of Object.values(PROVIDERS)) assert.match(p.endpoint, /^https:\/\//);
});

test('a live adapter is valid, but the connector refuses it: Stage 2 locked, no key, empty allow-list', () => {
  assert.equal(POLICY.approvedStage, 1);
  assert.deepEqual([...ALLOWED_HOSTS], []);
  const adapter = createLiveAdapter({ provider: 'anthropic', model: 'sonnet', fetchFn: async () => { throw new Error('must never be called'); } });
  assert.equal(assertAdapter(adapter), adapter);
  assert.throws(() => createConnector({ adapter, approve: async () => true }), /locked: Stage 2 is not approved/);
  const keys = createKeyStore();
  keys.set('anthropic', 'k'.repeat(32)); // even with a key held, Stage 2 still refuses
  assert.throws(() => createConnector({ adapter, keys, approve: async () => true }), /locked/);
});

test('model selection and switching: unknown provider, unpriced model and missing fetch are refused', () => {
  assert.throws(() => createLiveAdapter({ provider: 'nope', model: 'sonnet', fetchFn: () => {} }), /Unknown provider/);
  assert.throws(() => createLiveAdapter({ provider: 'openai', model: 'sonnet', fetchFn: () => {} }), /no priced model/);
  assert.throws(() => createLiveAdapter({ provider: 'anthropic', model: 'gpt', fetchFn: () => {} }), /no priced model/);
  assert.throws(() => createLiveAdapter({ provider: 'anthropic', model: 'sonnet' }), /needs a fetch function/);
  for (const m of ['haiku', 'sonnet', 'opus']) assert.equal(createLiveAdapter({ provider: 'anthropic', model: m, fetchFn: () => {} }).model, m);
});

test('Anthropic request and reply mapping (local fake fetch, no network)', async () => {
  const req = anthropicRequest({ model: 'claude-sonnet-5-5', system: 'S', prompt: 'P', maxTokens: 10 });
  assert.deepEqual(JSON.parse(req.body), { model: 'claude-sonnet-5-5', max_tokens: 10, system: 'S', messages: [{ role: 'user', content: 'P' }] });
  assert.equal(req.headers['x-api-key'], undefined, 'the key is never part of the built request');
  const seen = [];
  const adapter = createLiveAdapter({
    provider: 'anthropic', model: 'haiku',
    fetchFn: async (url, init) => { seen.push({ url, init }); return reply(200, { content: [{ type: 'text', text: 'hello' }], usage: { input_tokens: 5, output_tokens: 2 } }); },
  });
  const out = await adapter.complete({ system: 'S', prompt: 'P', maxTokens: 10, key: 'test-key-value-000' });
  assert.deepEqual(out, { text: 'hello', usage: { inputTokens: 5, outputTokens: 2 }, seen: [] });
  assert.equal(seen[0].url, 'https://api.anthropic.com/v1/messages');
  assert.equal(seen[0].init.headers['x-api-key'], 'test-key-value-000');
  assert.equal(JSON.parse(seen[0].init.body).model, 'claude-haiku-5-5');
  assert.throws(() => anthropicReply({ stop_reason: 'refusal', content: [] }), /declined/);
});

test('failure handling: 429 and 5xx are retried with growing waits, 4xx is not, and attempts are capped', async () => {
  assert.equal(RETRYABLE(429), true);
  assert.equal(RETRYABLE(503), true);
  assert.equal(RETRYABLE(400), false);
  assert.equal(RETRYABLE(401), false);
  const waits = [];
  const sleep = async (ms) => { waits.push(ms); };
  let n = 0;
  const ok = await withRetry(async () => { n += 1; return n < 3 ? reply(503) : reply(200); }, { sleep, baseMs: 100 });
  assert.equal(ok.status, 200);
  assert.deepEqual(waits, [100, 200]);
  n = 0;
  const bad = await withRetry(async () => { n += 1; return reply(400); }, { sleep: noSleep });
  assert.equal(bad.status, 400);
  assert.equal(n, 1);
  n = 0;
  const still = await withRetry(async () => { n += 1; return reply(429); }, { sleep: noSleep, attempts: 3 });
  assert.equal(still.status, 429);
  assert.equal(n, 3);
  assert.equal(waitFor(1, '5', { baseMs: 100, maxWaitMs: 8000 }), 5000, 'retry-after is respected');
  assert.equal(waitFor(1, '999', { maxWaitMs: 8000 }), 8000, 'but never above the ceiling');
  const adapter = createLiveAdapter({ provider: 'anthropic', model: 'sonnet', fetchFn: async () => reply(401), retry: { sleep: noSleep } });
  await assert.rejects(adapter.complete({ system: '', prompt: 'x', maxTokens: 1, key: 'k' }), /answered 401/);
});

test('rate limiter: at most N calls in any minute on this side', () => {
  let t = 0;
  const rl = createRateLimiter({ perMinute: 2, now: () => t });
  assert.equal(rl.take().ok, true);
  assert.equal(rl.take().ok, true);
  const no = rl.take();
  assert.equal(no.ok, false);
  assert.equal(no.retryInMs, 60_000);
  t = 60_000;
  assert.equal(rl.take().ok, true);
  assert.throws(() => createRateLimiter({ perMinute: 0 }), /at least 1/);
});

test('usage accounting: totals by day, provider and model; numbers only', () => {
  const log = createUsageLog({ now: () => '2027-01-02T10:00:00.000Z' });
  log.record({ provider: 'mock', model: 'sonnet', inputTokens: 10, outputTokens: 5, costUsd: 0.01, realCostUsd: 0 });
  log.record({ provider: 'mock', model: 'sonnet', inputTokens: 1, outputTokens: 1, costUsd: 0.002, outcome: 'refused' });
  log.record({ provider: 'mock', model: 'haiku', inputTokens: 3, outputTokens: 3, costUsd: 0.001 });
  const t = log.totals({ day: '2027-01-02' });
  const sonnet = t.find((x) => x.model === 'sonnet');
  assert.equal(sonnet.calls, 2);
  assert.equal(sonnet.failed, 1);
  assert.equal(sonnet.inputTokens, 11);
  assert.equal(sonnet.realCostUsd, 0);
  assert.equal(t.length, 2);
  assert.throws(() => log.record({ provider: 'mock', model: 'sonnet', costUsd: -1 }), /0 or more/);
  assert.throws(() => log.record({ provider: 'mock', model: 'sonnet', outcome: 'maybe' }), /outcome/);
});

test('nothing in the engine passes a real fetch to a live adapter', () => {
  for (const f of ['src/connector/connector.mjs', 'src/connector/runner.mjs', 'src/connector/providers.mjs']) {
    const text = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /globalThis\.fetch|fetchFn:\s*fetch\b/, `${f} must not wire the real fetch`);
  }
});
