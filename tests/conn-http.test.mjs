// The HTTP client: retries, timeouts, size limit, host allow-list, https-only, redaction.
// Some tests use the mock transport; others use a real local server (127.0.0.1, free port).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHttpClient, createMockTransport, createFetchTransport, deniedTransport, createDeniedTransport, ConnectorError, redact } from '../src/connectors/http.mjs';
import { createLoopbackFakeProvider } from '../src/connectors/loopback.mjs';

const HOSTS = ['api.example.test'];
const URL_OK = 'https://api.example.test/v1/items';
const noSleep = () => { const waits = []; return { waits, sleep: async (ms) => { waits.push(ms); } }; };
const code = (fn) => fn.then(() => 'no error', (e) => e.code);

test('a normal JSON request works and reports the number of attempts', async () => {
  const t = createMockTransport({ [`GET ${URL_OK}`]: { json: { ok: true } } });
  const http = createHttpClient({ transport: t });
  const r = await http.request({ url: URL_OK, allowedHosts: HOSTS });
  assert.deepEqual(r.data, { ok: true });
  assert.equal(r.attempts, 1);
});

test('429 is retried, honouring a bounded Retry-After', async () => {
  let n = 0;
  const t = createMockTransport({ [`GET ${URL_OK}`]: () => (++n < 3 ? { status: 429, headers: { 'Retry-After': n === 1 ? '2' : '9999' }, json: {} } : { json: { ok: 1 } }) });
  const s = noSleep();
  const http = createHttpClient({ transport: t, sleep: s.sleep, retries: 3 });
  const r = await http.request({ url: URL_OK, allowedHosts: HOSTS });
  assert.equal(r.attempts, 3);
  assert.deepEqual(s.waits, [2000, 30000]); // 2 s as asked; 9999 s cut down to the 30 s cap
});

test('5xx and network errors use exponential backoff with jitter, then give up with the right code', async () => {
  const t = createMockTransport({ [`GET ${URL_OK}`]: { status: 503, json: { error: 'down' } } });
  const s = noSleep();
  const http = createHttpClient({ transport: t, sleep: s.sleep, retries: 3, random: () => 0.5 });
  assert.equal(await code(http.request({ url: URL_OK, allowedHosts: HOSTS })), 'UPSTREAM');
  assert.equal(t.calls.length, 4);
  assert.deepEqual(s.waits, [300, 500, 900]); // 200*2^n + 0.5*200
  const failing = { kind: 'mock', allowLoopbackForTests: false, async request() { throw new Error('socket hang up'); } };
  const http2 = createHttpClient({ transport: failing, sleep: s.sleep, retries: 1 });
  assert.equal(await code(http2.request({ url: URL_OK, allowedHosts: HOSTS })), 'NETWORK');
});

test('other 4xx are not retried and map to clear codes', async () => {
  for (const [status, expected] of [[400, 'UPSTREAM'], [401, 'AUTH_REQUIRED'], [403, 'FORBIDDEN_SCOPE'], [404, 'UPSTREAM']]) {
    const t = createMockTransport({ [`GET ${URL_OK}`]: { status, json: { error: 'nope' } } });
    const http = createHttpClient({ transport: t, sleep: async () => {} });
    assert.equal(await code(http.request({ url: URL_OK, allowedHosts: HOSTS })), expected);
    assert.equal(t.calls.length, 1, `status ${status} must not be retried`);
  }
});

test('a POST is not retried unless it is flagged idempotent', async () => {
  const t = createMockTransport({ [`POST ${URL_OK}`]: { status: 503, json: {} } });
  const http = createHttpClient({ transport: t, sleep: async () => {}, retries: 2 });
  await code(http.request({ method: 'POST', url: URL_OK, allowedHosts: HOSTS, json: { a: 1 } }));
  assert.equal(t.calls.length, 1);
  await code(http.request({ method: 'POST', url: URL_OK, allowedHosts: HOSTS, json: { a: 1 }, idempotent: true }));
  assert.equal(t.calls.length, 4);
});

test('a slow answer times out (real server) and is reported as TIMEOUT', async () => {
  const fake = await createLoopbackFakeProvider();
  try {
    fake.behave.slowMs = 400;
    const http = createHttpClient({ transport: fake.transport, timeoutMs: 80, retries: 0 });
    const started = Date.now();
    assert.equal(await code(http.request({ url: `${fake.origin}/api/x`, allowedHosts: ['127.0.0.1'] })), 'TIMEOUT');
    assert.ok(Date.now() - started < 380);
  } finally { await fake.close(); }
});

test('a real 429 with Retry-After: 0 then success over a real socket', async () => {
  const fake = await createLoopbackFakeProvider();
  try {
    fake.behave.rateLimit = 2;
    fake.behave.retryAfterSeconds = 0;
    const http = createHttpClient({ transport: fake.transport, sleep: async () => {} });
    const r = await http.request({ url: `${fake.origin}/api/x`, allowedHosts: ['127.0.0.1'], headers: { 'x-api-key': fake.apiKey } });
    assert.equal(r.attempts, 3);
    assert.equal(r.data.ok, true);
  } finally { await fake.close(); }
});

test('the size limit is enforced on a real response', async () => {
  const fake = await createLoopbackFakeProvider();
  try {
    const http = createHttpClient({ transport: fake.transport, maxBytes: 20 });
    assert.equal(await code(http.request({ url: `${fake.origin}/api/x`, allowedHosts: ['127.0.0.1'], headers: { 'x-api-key': fake.apiKey } })), 'BAD_RESPONSE');
  } finally { await fake.close(); }
  const t = createMockTransport({ [`GET ${URL_OK}`]: { body: JSON.stringify({ pad: 'x'.repeat(500) }) } });
  assert.equal(await code(createHttpClient({ transport: t, maxBytes: 100 }).request({ url: URL_OK, allowedHosts: HOSTS })), 'BAD_RESPONSE');
});

test('a non-JSON answer and a redirect are BAD_RESPONSE', async () => {
  const t1 = createMockTransport({ [`GET ${URL_OK}`]: { body: '<html>oops</html>' } });
  assert.equal(await code(createHttpClient({ transport: t1 }).request({ url: URL_OK, allowedHosts: HOSTS })), 'BAD_RESPONSE');
  const t2 = createMockTransport({ [`GET ${URL_OK}`]: { status: 302, headers: { location: 'https://evil.example.test/' }, body: '' } });
  assert.equal(await code(createHttpClient({ transport: t2 }).request({ url: URL_OK, allowedHosts: HOSTS })), 'BAD_RESPONSE');
});

test('hosts outside the allow-list, a missing allow-list and plain http are BLOCKED before any transport call', async () => {
  const t = createMockTransport({});
  const http = createHttpClient({ transport: t });
  assert.equal(await code(http.request({ url: 'https://evil.example.test/x', allowedHosts: HOSTS })), 'BLOCKED');
  assert.equal(await code(http.request({ url: URL_OK })), 'BLOCKED');
  assert.equal(await code(http.request({ url: 'http://api.example.test/x', allowedHosts: HOSTS })), 'BLOCKED');
  assert.equal(await code(http.request({ url: 'https://user:pw@api.example.test/x', allowedHosts: HOSTS })), 'BLOCKED');
  assert.equal(t.calls.length, 0);
});

test('the real fetch transport refuses on its own: bad host, http, and loopback without the test flag', async () => {
  let fetched = 0;
  const spy = async () => { fetched += 1; return new Response('{}'); };
  const real = createFetchTransport({ fetchImpl: spy });
  assert.equal(real.kind, 'real');
  const ask = (url, hosts) => code(real.request({ method: 'GET', url, headers: {}, allowedHosts: hosts, signal: new AbortController().signal }));
  assert.equal(await ask('https://evil.example.test/x', HOSTS), 'BLOCKED');
  assert.equal(await ask('http://api.example.test/x', HOSTS), 'BLOCKED');
  assert.equal(await ask('http://127.0.0.1:9/x', ['127.0.0.1']), 'BLOCKED');       // no test flag
  assert.equal(await ask(URL_OK, undefined), 'BLOCKED');                          // no allow-list
  assert.equal(fetched, 0);
  const loop = createFetchTransport({ allowLoopbackForTests: true, fetchImpl: spy });
  assert.equal(loop.kind, 'loopback');
  assert.equal(await code(loop.request({ method: 'GET', url: 'http://localhost:9/x', headers: {}, allowedHosts: ['localhost'], signal: new AbortController().signal })), 'BLOCKED'); // only 127.0.0.1
  assert.equal(await code(loop.request({ method: 'GET', url: 'http://192.168.1.5/x', headers: {}, allowedHosts: ['192.168.1.5'], signal: new AbortController().signal })), 'BLOCKED');
  assert.equal(fetched, 0);
});

test('the denied transport refuses everything and counts attempts; it is the default', async () => {
  const own = createDeniedTransport();
  const http = createHttpClient({ transport: own });
  assert.equal(await code(http.request({ url: URL_OK, allowedHosts: HOSTS })), 'BLOCKED');
  assert.equal(own.attempts, 1);
  assert.equal(createHttpClient().transportKind, 'denied');
  assert.equal(deniedTransport.kind, 'denied');
});

test('secrets in addresses are refused, and secrets never appear in errors', async () => {
  const t = createMockTransport({ [`GET ${URL_OK}`]: { status: 500, body: '{"error":"boom","echo":"Bearer test-token-not-real-LEAK1234 and test-key-not-real-0001"}' } });
  const http = createHttpClient({ transport: t, sleep: async () => {}, retries: 0 });
  assert.equal(await code(http.request({ url: `${URL_OK}?api_key=test-key-not-real-0001`, allowedHosts: HOSTS })), 'BLOCKED');
  try {
    await http.request({ url: `${URL_OK}?fields=id`, allowedHosts: HOSTS, headers: { authorization: 'Bearer test-token-not-real-LEAK1234' }, secrets: ['test-token-not-real-LEAK1234'] });
    assert.fail('should have thrown');
  } catch (e) {
    assert.ok(e instanceof ConnectorError);
    assert.equal(/test-token-not-real|test-key-not-real/.test(`${e.message} ${JSON.stringify(e)} ${e.stack}`), false);
    assert.equal(e.message.includes('?fields'), false); // the query string is not echoed either
  }
});

test('redact() hides known secrets, bearer values and key=value pairs', () => {
  const out = redact('Authorization: Bearer abcdef123456 access_token=zzzzzz999 {"refresh_token":"qqqq1111"} plain test-token-not-real-0002', ['test-token-not-real-0002']);
  for (const leak of ['abcdef123456', 'zzzzzz999', 'qqqq1111', 'test-token-not-real-0002']) assert.equal(out.includes(leak), false, leak);
});
