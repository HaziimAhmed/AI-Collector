// The AI Connector behind the bridge: MOCK ONLY. Nothing here reaches a provider:
// the bridge process has no network (outbound guard), and the engine's live gate is shut.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { call, ENGINE, BRIDGE, startHarness, type Reply } from './bridge-helpers';
import { enginePresent, needEngine } from './engine-presence';

describe('bridge: AI Connector (mock only)', () => {
  let port = 0;
  let stop = () => {};
  const post = (path: string, value: unknown) => call(port, { method: 'POST', path, body: JSON.stringify(value), headers: { 'Content-Type': 'application/json' } });
  const replies: Reply[] = [];
  const track = async (p: Promise<Reply>) => { const r = await p; replies.push(r); return r; };
  const preview = async (prompt: string) => (await track(post('/connector/preview', { prompt }))).json().result;

  beforeAll(async () => {
    if (!enginePresent) return;
    const h = await startHarness({ ANTHROPIC_API_KEY: 'sk-ant-FAKE-must-not-leak' });
    port = h.port;
    stop = () => h.child.kill();
  }, 30000);
  afterAll(() => stop());

  it('the engine connector files are present and the stage is still 1', (ctx) => {
    needEngine(ctx);
    expect(readFileSync(join(ENGINE, 'engine/policy.mjs'), 'utf8')).toMatch(/approvedStage: 1,/);
    expect(readFileSync(join(ENGINE, 'src/connector/outbound.mjs'), 'utf8')).toMatch(/ALLOWED_HOSTS = Object\.freeze\(\[\]\)/);
  });

  it('status says mock, simulated, no key, not live, and /status still reports no live provider', async (ctx) => {
    needEngine(ctx);
    const s = await track(call(port, { path: '/connector/status' }));
    expect(s.status).toBe(200);
    expect(s.json()).toMatchObject({ engineFunction: 'connector.status', live: false, result: { provider: 'mock', kind: 'mock', simulated: true, keyHeld: false, live: false, spentTodayUsd: 0 } });
    const top = (await track(call(port, { path: '/status' }))).json();
    expect(top).toMatchObject({ liveProviders: 0, live: false, approvedStage: 1 });
    expect(top.offers).toEqual(expect.arrayContaining(['GET /connector/status', 'POST /connector/preview']));
    expect(s.headers['x-ai-collector-live']).toBe('false');
  });

  it('preview shows the masked text, the model, the estimate and the caps, and masks personal data', async (ctx) => {
    needEngine(ctx);
    const p = await preview('Contact owner@private.example.test or +20 100 123 4567 about https://leak.example.test/x');
    expect(p).toMatchObject({ provider: 'mock', model: 'sonnet', simulated: true, promptWasMasked: true });
    expect(p.maxCostUsd).toBeGreaterThan(0);
    expect(p.caps.perCallUsd).toBeGreaterThan(0);
    expect(p.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(p)).not.toMatch(/private\.example|123 4567|leak\.example/);
  });

  it('refuses to run without the approved hash, or with the wrong one, and spends nothing', async (ctx) => {
    needEngine(ctx);
    const before = (await call(port, { path: '/connector/status' })).json().result.spentTodayUsd;
    const none = await track(post('/connector/run', { prompt: 'Write one caption.' }));
    expect(none.status).toBe(403);
    expect(none.json().error.code).toBe('not-approved');
    const wrong = await track(post('/connector/run', { prompt: 'Write one caption.', approvedHash: 'a'.repeat(64) }));
    expect(wrong.status).toBe(403);
    // a hash approved for a different text does not approve this one
    const other = await preview('A different text.');
    const swapped = await track(post('/connector/run', { prompt: 'Write one caption.', approvedHash: other.hash }));
    expect(swapped.status).toBe(403);
    for (const bad of ['', 'short', 5, null]) expect((await track(post('/connector/run', { prompt: 'x', approvedHash: bad }))).status).toBe(403);
    expect((await call(port, { path: '/connector/status' })).json().result.spentTodayUsd).toBe(before);
  });

  it('runs the mock with the approved hash: a simulated reply, booked against the caps, nothing spent', async (ctx) => {
    needEngine(ctx);
    const prompt = 'Write one caption about small bags. Mail me at owner@private.example.test';
    const p = await preview(prompt);
    const r = await track(post('/connector/run', { prompt, approvedHash: p.hash }));
    expect(r.status).toBe(200);
    const body = r.json();
    expect(body).toMatchObject({ engineFunction: 'connector.request', live: false, result: { simulated: true, provider: 'mock', realCostUsd: 0 } });
    expect(body.result.costUsd).toBeGreaterThan(0);
    expect(body.result.text).toMatch(/SIMULATED/);
    expect(r.body).not.toMatch(/private\.example/);
    // approval names exact text: the same hash does not approve a changed text
    const again = await track(post('/connector/run', { prompt: prompt + ' more', approvedHash: p.hash }));
    expect(again.status).toBe(403);
    expect((await call(port, { path: '/connector/status' })).json().result.spentTodayUsd).toBeGreaterThan(0);
  });

  it('refuses unknown fields: no provider, key, model, cap or live switch can be sent', async (ctx) => {
    needEngine(ctx);
    for (const extra of [{ provider: 'anthropic' }, { key: 'sk-INVENTED-test-key-123456' }, { apiKey: 'x' }, { model: 'opus' }, { live: true }, { caps: { perCallUsd: 2 } }, { stage: 2 }]) {
      const r = await track(post('/connector/preview', { prompt: 'Hello', ...extra }));
      expect(r.status, JSON.stringify(extra)).toBe(400);
      const r2 = await track(post('/connector/run', { prompt: 'Hello', approvedHash: 'a'.repeat(64), ...extra }));
      expect(r2.status, JSON.stringify(extra)).toBe(400);
    }
  });

  it('keeps the security gate: wrong origin, missing client header, wrong method, query string', async (ctx) => {
    needEngine(ctx);
    expect((await call(port, { path: '/connector/status', headers: { Origin: 'http://evil.test' } })).status).toBe(403);
    expect((await call(port, { path: '/connector/status', headers: { 'X-AI-Collector-Client': undefined } })).status).toBe(403);
    expect((await call(port, { path: '/connector/status', method: 'DELETE' })).status).toBe(405);
    expect((await call(port, { path: '/connector/preview' })).status).toBe(405);
    expect((await call(port, { path: '/connector/status?x=1' })).status).toBe(400);
    expect((await call(port, { path: '/connector/live', method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } })).status).toBe(404);
    expect((await call(port, { path: '/connector/preview', method: 'POST', body: '{"prompt":"x"}', headers: { 'Content-Type': 'text/plain' } })).status).toBe(415);
  });

  it('refuses a prompt that is too long or not text', async (ctx) => {
    needEngine(ctx);
    expect((await track(post('/connector/preview', { prompt: 'x'.repeat(4001) }))).status).toBe(400);
    expect((await track(post('/connector/preview', { prompt: 5 }))).status).toBe(400);
    expect((await track(post('/connector/preview', {}))).status).toBe(400);
  });

  it('no answer holds a key, a secret from the environment, or a personal value', async (ctx) => {
    needEngine(ctx);
    for (const r of replies) {
      expect(r.body).not.toMatch(/sk-ant-FAKE|sk-INVENTED|private\.example|123 4567|leak\.example/);
      expect(r.headers['x-ai-collector-live']).toBe('false');
    }
  });

  it('the bridge code adds no provider, key or network use', () => {
    const code = readFileSync(join(BRIDGE, 'connector-routes.mjs'), 'utf8');
    expect(code).not.toMatch(/node:(child_process|net|tls|dns|dgram|http|https|worker_threads)|\bfetch\(|process\.env|api[_-]?key|import\(/i);
  });
});
