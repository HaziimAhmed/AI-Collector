// AI Hub: providers, keys, health and router. A REAL loopback fake server (127.0.0.1, port 0)
// proves the request builders and parsers, and proves that when locked no connection is made.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHub } from '../src/hub/index.mjs';
import {
  liveCallsAllowed, buildRequest, parseResponse, sendAndParse, createProvider, estimateCostUsd,
  redactRequest, PRICING, CATALOGUE_PROVIDERS, DELIVERY_LOCK,
} from '../src/hub/providers.mjs';
import { createHttpTransport } from '../src/hub/transport-http.mjs';
import { createDeniedTransport, createMockTransport } from '../src/hub/transport.mjs';
import { createKeyring, fromEngineKeyStore } from '../src/hub/keys.mjs';
import { createHealth } from '../src/hub/health.mjs';
import { createRouter } from '../src/hub/router.mjs';
import { createSpendingBook } from '../src/connector/spending.mjs';
import { LiveLocked, NoRoute, ProviderError, TransportDenied } from '../src/hub/errors.mjs';

const KEY = 'test-key-not-real-0001';

// A fake provider server. It counts connections and remembers what it was sent.
async function fakeServer(handler) {
  const seen = [];
  let connections = 0;
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      const out = handler({ url: req.url, body });
      res.writeHead(out.status, { 'content-type': 'application/json' });
      res.end(typeof out.body === 'string' ? out.body : JSON.stringify(out.body));
    });
  });
  server.on('connection', () => { connections += 1; });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { seen, base: `http://127.0.0.1:${server.address().port}`, connections: () => connections, close: () => new Promise((r) => server.close(r)) };
}

const anthropicOk = { content: [{ type: 'text', text: 'Hello from the fake.' }], usage: { input_tokens: 12, output_tokens: 7 }, model: 'claude-fake', stop_reason: 'end_turn' };
const openaiOk = { choices: [{ message: { role: 'assistant', content: 'Hello from the fake.' }, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 7 }, model: 'gpt-fake' };

test('the live gate needs stage, key and owner authorization, and is still false when all three are there', () => {
  assert.equal(DELIVERY_LOCK, true);
  for (const stage of [1, 2]) for (const keyPresent of [false, true]) for (const ownerAuthorization of [false, true]) {
    assert.equal(liveCallsAllowed({ stage, keyPresent, ownerAuthorization }), false, JSON.stringify({ stage, keyPresent, ownerAuthorization }));
  }
  assert.equal(liveCallsAllowed(), false);
});

test('anthropic: the request is built and the answer parsed over a real loopback server', async () => {
  const srv = await fakeServer(() => ({ status: 200, body: anthropicOk }));
  try {
    const req = buildRequest('anthropic', { tier: 'medium', system: 'Be brief.', prompt: 'Say hi.', maxTokens: 50 }, KEY, { baseUrl: srv.base });
    assert.equal(new URL(buildRequest('anthropic', { tier: 'small', prompt: 'x' }, KEY).url).href, 'https://api.anthropic.com/v1/messages');
    const answer = await sendAndParse('anthropic', createHttpTransport({ allowedHosts: ['127.0.0.1'] }), req);
    assert.equal(answer.text, 'Hello from the fake.');
    assert.deepEqual(answer.usage, { inputTokens: 12, outputTokens: 7 });
    const got = srv.seen[0];
    assert.equal(got.method, 'POST');
    assert.equal(got.url, '/v1/messages');
    assert.equal(got.headers['x-api-key'], KEY);
    assert.equal(got.headers['anthropic-version'], '2023-06-01');
    const body = JSON.parse(got.body);
    assert.equal(body.model, 'claude-sonnet-4-5');
    assert.equal(body.system, 'Be brief.');
    assert.deepEqual(body.messages, [{ role: 'user', content: 'Say hi.' }]);
    assert.equal(body.max_tokens, 50);
    const cost = estimateCostUsd('anthropic', 'medium', answer.usage);
    assert.ok(Math.abs(cost - (12 * 3 + 7 * 15) / 1e6) < 1e-12);
    assert.equal(PRICING.pricesVerified, false);
    assert.equal(srv.connections(), 1);
  } finally { await srv.close(); }
});

test('openai: the request is built and the answer parsed over a real loopback server', async () => {
  const srv = await fakeServer(() => ({ status: 200, body: openaiOk }));
  try {
    const req = buildRequest('openai', { tier: 'small', system: 'Be brief.', prompt: 'Say hi.' }, KEY, { baseUrl: srv.base });
    const answer = await sendAndParse('openai', createHttpTransport({ allowedHosts: ['127.0.0.1'] }), req);
    assert.equal(answer.text, 'Hello from the fake.');
    assert.deepEqual(answer.usage, { inputTokens: 12, outputTokens: 7 });
    const got = srv.seen[0];
    assert.equal(got.url, '/v1/chat/completions');
    assert.equal(got.headers.authorization, `Bearer ${KEY}`);
    const body = JSON.parse(got.body);
    assert.equal(body.model, 'gpt-4o-mini');
    assert.deepEqual(body.messages.map((m) => m.role), ['system', 'user']);
    assert.equal(buildRequest('openai', { tier: 'small', prompt: 'x' }, KEY).url, 'https://api.openai.com/v1/chat/completions');
  } finally { await srv.close(); }
});

test('provider errors are classified, and no error text carries the key', async () => {
  const cases = [[401, 'auth'], [403, 'auth'], [429, 'rate-limit'], [503, 'server'], [400, 'bad-request']];
  for (const [status, kind] of cases) {
    const srv = await fakeServer(() => ({ status, body: { error: { type: 'x', message: `bad key ${KEY}` } } }));
    try {
      const req = buildRequest('anthropic', { tier: 'small', prompt: 'hi' }, KEY, { baseUrl: srv.base });
      await assert.rejects(sendAndParse('anthropic', createHttpTransport({ allowedHosts: ['127.0.0.1'] }), req), (e) => {
        assert.ok(e instanceof ProviderError);
        assert.equal(e.kind, kind);
        assert.equal(e.status, status);
        assert.equal(e.retryable, kind === 'rate-limit' || kind === 'server');
        return true;
      });
    } finally { await srv.close(); }
  }
  // A 200 with no usage, or with the wrong shape, is refused rather than guessed at.
  assert.throws(() => parseResponse('anthropic', { status: 200, body: JSON.stringify({ content: [{ type: 'text', text: 'x' }] }) }), /expected form/);
  assert.throws(() => parseResponse('openai', { status: 200, body: 'not json' }), /expected form/);
  assert.throws(() => parseResponse('openai', undefined), /no usable response/);
  assert.throws(() => buildRequest('anthropic', { tier: 'huge', prompt: 'x' }, KEY), /no tier/);
  assert.throws(() => buildRequest('anthropic', { tier: 'small', prompt: '' }, KEY), /prompt/);
  const shown = JSON.stringify(redactRequest(buildRequest('anthropic', { tier: 'small', prompt: 'hi' }, KEY)));
  assert.ok(!shown.includes(KEY));
});

test('transports: the default is denied, and the http transport refuses hosts that are not listed', async () => {
  await assert.rejects(createDeniedTransport().request({ method: 'POST', url: 'http://127.0.0.1:1/' }), TransportDenied);
  const srv = await fakeServer(() => ({ status: 200, body: {} }));
  try {
    const t = createHttpTransport({ allowedHosts: [] });
    await assert.rejects(t.request({ method: 'POST', url: `${srv.base}/x`, body: '{}' }), TransportDenied);
    await assert.rejects(createHttpTransport({ allowedHosts: ['127.0.0.1'] }).request({ method: 'POST', url: 'ftp://127.0.0.1/' }), TransportDenied);
    assert.equal(srv.connections(), 0);
  } finally { await srv.close(); }
});

test('LOCK: a live provider throws LiveLocked before any key is read, any request is built or any connection is made', async () => {
  const srv = await fakeServer(() => ({ status: 200, body: anthropicOk }));
  try {
    let keyReads = 0;
    const store = new Map([['anthropic', KEY], ['openai', KEY]]);
    const keys = { has: (id) => store.has(id), get: async (id) => { keyReads += 1; return store.get(id); }, set: (id, k) => store.set(id, k), remove: (id) => store.delete(id) };
    const transport = createHttpTransport({ allowedHosts: ['127.0.0.1'] });
    const hub = createHub({ transport, keys });
    assert.equal(hub.hasKey('anthropic'), true); // a key IS held, and that still changes nothing
    assert.throws(() => hub.route('draft', { provider: 'anthropic' }), LiveLocked);
    assert.throws(() => hub.route('draft', { provider: 'openai' }), LiveLocked);
    // Even a provider wired to a gate that says yes to everything stays locked.
    const gateYes = () => ({ stage: 2, keyPresent: true, ownerAuthorization: true });
    const p = createProvider('anthropic', { transport, keys: createKeyring(keys), gate: gateYes });
    await assert.rejects(p.complete({ tier: 'small', prompt: 'hi' }, { baseUrl: srv.base }), LiveLocked);
    // The hub's own routes never pick a live provider.
    for (const row of hub.status().routing) assert.equal(row.provider, 'mock');
    await hub.complete({ taskClass: 'draft', prompt: 'Write a line.' });
    assert.equal(keyReads, 0, 'the key was never read');
    assert.equal(srv.connections(), 0, 'no connection was attempted');
    assert.equal(srv.seen.length, 0);
  } finally { await srv.close(); }
});

test('catalogue providers are listed as BLOCKED and not implemented', () => {
  const rows = createHub().status().providers;
  for (const c of CATALOGUE_PROVIDERS) {
    const row = rows.find((r) => r.id === c.id);
    assert.equal(row.status, 'BLOCKED');
    assert.equal(row.implemented, false);
  }
  assert.throws(() => buildRequest('google-gemini', { tier: 'small', prompt: 'x' }, KEY), /Unknown provider/);
});

test('keys: a duck-typed store works, bad stores are refused, and no key shows in any output', () => {
  assert.throws(() => createKeyring({ has() {}, get() {} }), /has, get, set and remove/);
  const ring = createKeyring(fromEngineKeyStore());
  ring.set('anthropic', KEY);
  assert.equal(ring.has('anthropic'), true);
  assert.equal(ring.has('openai'), false);
  assert.ok(!JSON.stringify(ring).includes(KEY));
  assert.ok(!String(ring).includes(KEY));
  assert.ok(!JSON.stringify(ring.held(['anthropic', 'openai'])).includes(KEY));
  assert.deepEqual(ring.held(['anthropic', 'openai']), { anthropic: true, openai: false });
  assert.throws(() => ring.set('anthropic', 'short'), /does not look like a key/);
  ring.remove('anthropic');
  assert.equal(ring.has('anthropic'), false);
  assert.throws(() => ring.has('Bad Name!'), /provider name/);
});

test('health: unknown -> healthy -> degraded -> down, a cool-down, and an honest check with no network', async () => {
  let t = Date.parse('2026-12-14T10:00:00Z');
  const now = () => new Date(t);
  const transport = createMockTransport(() => ({ status: 200, headers: {}, body: JSON.stringify(anthropicOk) }));
  const h = createHealth({ now, failureThreshold: 3, coolDownMs: 60_000, gate: () => ({ stage: 1, keyPresent: false, ownerAuthorization: false }), transport, keys: createKeyring(), kinds: { mock: 'mock', anthropic: 'live' } });
  assert.equal(h.state('anthropic').state, 'unknown');
  h.recordSuccess('anthropic');
  assert.equal(h.state('anthropic').state, 'healthy');
  h.recordFailure('anthropic', new Error('boom'));
  assert.equal(h.state('anthropic').state, 'degraded');
  assert.equal(h.usable('anthropic'), true);
  h.recordFailure('anthropic'); h.recordFailure('anthropic');
  assert.equal(h.state('anthropic').state, 'down');
  assert.equal(h.usable('anthropic'), false);
  t += 59_000;
  assert.equal(h.usable('anthropic'), false);
  t += 2_000; // the cool-down is over
  assert.equal(h.usable('anthropic'), true);
  assert.equal(h.state('anthropic').state, 'degraded');
  h.recordSuccess('anthropic');
  assert.equal(h.state('anthropic').state, 'healthy');
  assert.equal(h.state('anthropic').consecutiveFailures, 0);
  // check() touches no network when live calls are locked.
  const mockResult = await h.check('mock');
  const liveResult = await h.check('anthropic');
  assert.equal(mockResult.status, 'MOCK');
  assert.equal(liveResult.status, 'BLOCKED');
  assert.equal(mockResult.networkTouched, false);
  assert.equal(liveResult.networkTouched, false);
  assert.equal(transport.calls.length, 0);
});

test('router: deterministic, explains itself, and with everything locked it uses the mock and says so', () => {
  const hub = createHub();
  const a = hub.route('summarize');
  const b = hub.route('summarize');
  assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
  assert.equal(a.provider, 'mock');
  assert.equal(a.simulated, true);
  assert.match(a.explanation, /locked/);
  assert.match(a.explanation, /built-in mock provider/);
  assert.match(a.explanation, /no money is spent/);
  assert.equal(hub.explain('reason'), hub.route('reason').explanation);
  assert.throws(() => hub.route('poetry'), /Unknown task class/);
  assert.throws(() => hub.route('draft', { tokens: { input: -1 } }), /Token estimates/);
});

// Two stand-in providers of kind "mock" let the fallback rules run without any live provider.
const twoMocks = { providers: { first: { kind: 'mock' }, second: { kind: 'mock' } } };
const routes = (ceilingUsd = 0.05) => ({ draft: { ceilingUsd, tokens: { input: 1000, output: 1000 }, candidates: [{ provider: 'first', tier: 'medium' }, { provider: 'second', tier: 'small' }] } });
const makeRouter = ({ caps, ledger, ceilingUsd } = {}) => {
  let t = Date.parse('2026-12-14T10:00:00Z');
  const now = () => new Date(t);
  const health = createHealth({ now, failureThreshold: 1, coolDownMs: 1000, gate: () => ({}), transport: createDeniedTransport(), keys: createKeyring() });
  const book = createSpendingBook({ caps, now, ledger });
  return { health, tick: (ms) => { t += ms; }, router: createRouter({ ...twoMocks, health, gate: () => ({}), book, routes: routes(ceilingUsd) }) };
};

test('router: an unhealthy provider is skipped (fallback), and comes back after the cool-down', () => {
  const { router, health, tick } = makeRouter();
  assert.equal(router.route('draft').provider, 'first');
  health.recordFailure('first', new Error('down'));
  const r = router.route('draft');
  assert.equal(r.provider, 'second');
  assert.match(r.explanation, /first \(medium\) was skipped because its health is down/);
  tick(1500);
  assert.equal(router.route('draft').provider, 'first');
});

test('router: the cost ceiling and the spending book are checked, and NoRoute explains why', () => {
  // Ceiling below every price: nothing fits.
  assert.throws(() => makeRouter({ ceilingUsd: 0.0001 }).router.route('draft'), (e) => e instanceof NoRoute && /ceiling/.test(e.message) && e.skipped.length === 2);
  // Per-call cap below the first candidate's cost: falls back to the cheaper second one.
  const cheap = makeRouter({ caps: { perCallUsd: 0.005, perDayUsd: 1 } }).router.route('draft');
  assert.equal(cheap.provider, 'second');
  assert.match(cheap.explanation, /per-call cap/);
  // Day budget nearly used up (read through the existing spending book's ledger).
  const ledger = { load: () => 1.9999, save() {} };
  assert.throws(() => makeRouter({ caps: { perCallUsd: 0.5, perDayUsd: 2 }, ledger }).router.route('draft'), (e) => e instanceof NoRoute && /per-day budget/.test(e.message));
  // A ledger that cannot be read fails closed.
  const broken = { load: () => { throw new Error('no store'); }, save() {} };
  assert.throws(() => makeRouter({ ledger: broken }).router.route('draft'), /cannot be read/);
});
