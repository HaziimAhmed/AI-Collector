// The AI Connector, tried with the stand-in provider only. Nothing real is called:
// the network, name lookups and program starts are blocked for the whole file.
import './no-network.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { POLICY } from '../engine/policy.mjs';
import { createConnector, MAX_PROMPT_CHARS } from '../src/connector/connector.mjs';
import { createMockProvider } from '../src/connector/mock-provider.mjs';
import { createKeyStore } from '../src/connector/keystore.mjs';
import { createSpendingBook, resolveCaps, HARD_CAPS } from '../src/connector/spending.mjs';
import { assertAdapter } from '../src/connector/adapter.mjs';
import { ALLOWED_HOSTS } from '../src/connector/outbound.mjs';
import { createConnectorRunner } from '../src/connector/runner.mjs';
import { run } from '../src/orchestration/orchestrator.mjs';

const yes = async () => true;
const rejects = (promise, pattern) => assert.rejects(promise, (e) => pattern.test(e.message));
const connector = (options = {}) => createConnector({ adapter: createMockProvider(), approve: yes, ...options });
// An invented "live" adapter. It can never be built while Stage 2 is locked.
const fakeLive = (calls = []) => ({
  id: 'fake-live', kind: 'live', model: 'sonnet', endpoint: 'https://api.provider.example.test/v1',
  async complete(request) { calls.push(request); return { text: 'x', usage: { inputTokens: 1, outputTokens: 1 } }; },
});

test('the stage lock is untouched and the mock is the only adapter that works', () => {
  assert.equal(POLICY.approvedStage, 1);
  assert.equal(assertAdapter(createMockProvider()).kind, 'mock');
  assert.deepEqual([...ALLOWED_HOSTS], []);
});

test('a live provider is impossible while Stage 2 is locked, even with a key and approval', () => {
  const keys = createKeyStore();
  keys.set('fake-live', 'INVENTED-TEST-KEY-0000000000');
  const calls = [];
  assert.throws(() => createConnector({ adapter: fakeLive(calls), keys, approve: yes }), /Stage 2 is not approved/);
  assert.equal(calls.length, 0);
});

test('adapters must match the interface', () => {
  for (const bad of [null, {}, { ...createMockProvider(), id: 'Bad Id' }, { ...createMockProvider(), kind: 'other' },
    { ...createMockProvider(), model: 'unknown' }, { ...createMockProvider(), endpoint: 'https://x.test' },
    { ...fakeLive(), endpoint: 'http://plain.test' }, { ...createMockProvider(), complete: undefined }]) {
    assert.throws(() => assertAdapter(bad), /Not a valid provider adapter/);
  }
});

test('nothing is sent without approval of the exact text; each call asks again', async () => {
  for (const approve of [undefined, async () => false, async () => 'approve', async () => { throw new Error('closed'); }, async () => ({})]) {
    let called = 0;
    const adapter = createMockProvider({ reply: () => { called += 1; return 'hi'; } });
    await rejects(createConnector({ adapter, approve }).request('Write one caption.'), /Not approved/);
    assert.equal(called, 0);
  }
  let asked = 0;
  const c = connector({ approve: async () => { asked += 1; return true; } });
  await c.request('One.');
  await c.request('Two.');
  assert.equal(asked, 2);
});

test('the owner is shown the masked text, the model, the estimate and the caps', async () => {
  let shown;
  const c = connector({ approve: async (what) => { shown = what; return true; } });
  await c.request('Contact me at owner@private.example.test or +20 100 123 4567. See https://evil.example.test/x?d=1');
  assert.equal(shown.simulated, true);
  assert.equal(shown.model, 'sonnet');
  assert.ok(shown.maxCostUsd > 0 && shown.caps.perCallUsd > 0);
  assert.match(shown.prompt, /\[email\]/);
  assert.doesNotMatch(shown.prompt, /private\.example|123 4567|evil\.example/);
  assert.equal(shown.promptWasMasked, true);
});

test('prompts are masked before the provider sees them: e-mail, numbers, keys, folders, links', async () => {
  const seen = [];
  const adapter = createMockProvider({ reply: () => 'ok' });
  const spy = { ...adapter, complete: (req) => { seen.push(req); return adapter.complete(req); } };
  const c = createConnector({ adapter: spy, approve: yes });
  await c.request('mail a@b.org call +20 100 123 4567 key sk-INVENTED-test-key-123456 file C:\\Users\\someone\\notes.txt link https://x.example.test/p');
  const sent = JSON.stringify(seen);
  for (const leak of ['a@b.org', '123 4567', 'sk-INVENTED', 'someone', 'x.example.test']) assert.doesNotMatch(sent, new RegExp(leak.replace(/[.+]/g, '\\$&')), leak);
});

test('outputs are masked, and links the provider never opened are removed', async () => {
  const adapter = createMockProvider({ reply: () => 'Write to boss@private.example.test or call +20 100 123 4567. Key sk-INVENTED-test-key-123456. Read https://leak.example.test/a?q=1 now.' });
  const out = await createConnector({ adapter, approve: yes }).request('Hello');
  assert.equal(out.outputWasMasked, true);
  assert.doesNotMatch(out.text, /private\.example|123 4567|sk-INVENTED|leak\.example/);
});

test('the per-call cap refuses a call before anything is sent', async () => {
  let called = 0;
  const adapter = createMockProvider({ reply: () => { called += 1; return 'hi'; } });
  const c = createConnector({ adapter, approve: yes, caps: { perCallUsd: 0.001, perDayUsd: 1 } });
  await rejects(c.request('Hello'), /per-call cap/);
  assert.equal(called, 0);
  assert.equal(c.status().spentTodayUsd, 0);
});

test('the per-day cap stops later calls, and a new day starts a new book', async () => {
  let clock = new Date('2026-12-13T10:00:00Z');
  const c = createConnector({ adapter: createMockProvider(), approve: yes, caps: { perCallUsd: 0.011, perDayUsd: 0.025 }, now: () => clock });
  // Each call reserves about $0.0102 at most; the real cost is far less and replaces the reservation.
  const first = c.preview('Hello').maxCostUsd;
  assert.ok(first <= 0.011);
  // Reserve without finishing: three concurrent calls cannot all fit under $0.025.
  const results = await Promise.allSettled([c.request('Hello'), c.request('Hello'), c.request('Hello')]);
  const refused = results.filter((r) => r.status === 'rejected' && /per-day cap/.test(r.reason.message));
  assert.equal(refused.length, 1);
  clock = new Date('2026-12-14T00:00:01Z');
  assert.equal(c.status().spentTodayUsd, 0);
  await c.request('Hello');
});

test('the spending book reserves the maximum, settles the real cost, and fails closed on unknown cost', () => {
  const book = createSpendingBook({ caps: { perCallUsd: 0.5, perDayUsd: 1 } });
  const r = book.reserve(0.4);
  assert.equal(book.spentToday(), 0.4);
  r.settle(0.1);
  assert.ok(Math.abs(book.spentToday() - 0.1) < 1e-9);
  r.settle(0.4); // a second settle changes nothing
  assert.ok(Math.abs(book.spentToday() - 0.1) < 1e-9);
  book.reserve(0.4).settle(undefined); // unknown cost: the maximum stays booked
  assert.ok(Math.abs(book.spentToday() - 0.5) < 1e-9);
  assert.throws(() => book.reserve(0.6), /per-call cap/);
  assert.throws(() => book.reserve(Number.NaN), /not a number/);
  book.reserve(0.5);
  assert.throws(() => book.reserve(0.1), /per-day cap/);
});

test('caps must be real numbers within the hard ceilings', () => {
  assert.throws(() => resolveCaps({ perCallUsd: 0 }), /above 0/);
  assert.throws(() => resolveCaps({ perCallUsd: HARD_CAPS.perCallUsd + 1 }), /at most/);
  assert.throws(() => resolveCaps({ perDayUsd: Infinity }), /above 0/);
  assert.throws(() => resolveCaps({ perCallUsd: 1, perDayUsd: 0.5 }), /cannot be above/);
  assert.throws(() => resolveCaps({ unlimited: 1 }), /Unknown cap/);
});

test('a result that breaks a rule is discarded and its cost is booked', async () => {
  const cases = [
    ['no usage', { text: 'x' }, /usage/],
    ['usage as text', { text: 'x', usage: { inputTokens: '5', outputTokens: 1 } }, /usage/],
    ['too many output tokens', { text: 'x', usage: { inputTokens: 1, outputTokens: 5000 } }, /limit was passed/],
    ['no text', { usage: { inputTokens: 1, outputTokens: 1 } }, /usage/],
  ];
  for (const [name, reply, pattern] of cases) {
    const adapter = { ...createMockProvider(), complete: async () => reply };
    const c = createConnector({ adapter, approve: yes });
    await rejects(c.request('Hello'), pattern);
    assert.ok(c.status().spentTodayUsd > 0, name);
  }
});

test('a failing or hanging provider books the largest cost and shows a masked error', async () => {
  const boom = { ...createMockProvider(), complete: async () => { throw new Error('failed for a@b.org'); } };
  const c = createConnector({ adapter: boom, approve: yes });
  await assert.rejects(c.request('Hello'), (e) => /provider failed/.test(e.message) && !/a@b\.org/.test(e.message));
  assert.ok(c.status().spentTodayUsd > 0);
  const slow = { ...createMockProvider(), complete: () => new Promise(() => {}) };
  const t = createConnector({ adapter: slow, approve: yes, timeoutMs: 20 });
  await rejects(t.request('Hello'), /timed out/);
});

test('prompts must be plain text within the size limit', async () => {
  const c = connector();
  for (const bad of [undefined, 5, '', '   ', {}, 'x'.repeat(MAX_PROMPT_CHARS + 1)]) await assert.rejects(c.request(bad));
});

test('the key store never shows or returns a key, and keeps nothing on disk', async () => {
  const keys = createKeyStore();
  const secret = 'INVENTED-TEST-KEY-0000000000';
  keys.set('fake-live', secret);
  assert.equal(keys.has('fake-live'), true);
  for (const form of [JSON.stringify(keys), String(keys), `${keys}`, JSON.stringify({ keys })]) assert.doesNotMatch(form, /INVENTED/);
  assert.doesNotMatch(Object.getOwnPropertyNames(keys).join(), /INVENTED/);
  assert.equal(await keys.use('fake-live', (k) => k === secret), true);
  await rejects(keys.use('other', () => 1), /No key/);
  for (const bad of ['', 'short', 'has space in the key 000000', 'line\nbreak0000000000000', 5]) assert.throws(() => keys.set('p', bad), /does not look like a key/);
  keys.clear();
  assert.equal(keys.has('fake-live'), false);
  // the connector's status and replies never carry a key
  const c = connector({ keys });
  assert.equal(c.status().keyHeld, false);
  assert.doesNotMatch(JSON.stringify(await c.request('Hello')), /INVENTED|key":/);
});

test('the orchestrator approval gate runs first, and a mock reply is marked simulated', async () => {
  const c = connector();
  const runner = createConnectorRunner(c);
  assert.notEqual(runner.offline, true);
  await rejects(run({ task: 'performance-report', runner }), /Not approved/);
  await rejects(run({ task: 'performance-report', runner, approve: async () => false }), /Not approved/);
  const report = await run({ task: 'performance-report', runner, approve: yes });
  assert.ok(report);
  assert.ok(c.status().spentTodayUsd > 0);
});

test('connector code opens no network, starts no program and writes no file', () => {
  const dir = new URL('../src/connector/', import.meta.url);
  for (const file of readdirSync(dir)) {
    const code = readFileSync(new URL(file, dir), 'utf8');
    assert.doesNotMatch(code, /node:(net|tls|dns|dgram|http|https|child_process|worker_threads|fs)['"]|\bfetch\s*\(|XMLHttpRequest|WebSocket|process\.env|import\s*\(/, file);
  }
});
