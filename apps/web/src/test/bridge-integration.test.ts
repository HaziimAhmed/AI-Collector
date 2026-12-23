// Step 3c: the app's real bridge client against the real bridge and the real
// engine (no stubs). The bridge runs in its own guarded process. Requests go
// through node:http with the app's Origin, exactly as a browser on
// http://localhost:8080 would send them.
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createBridgeClient, type BridgeClient } from '@/api/bridge/bridgeClient';
import { EngineApi } from '@/api/bridge/engineApi';
import { registryDifferences } from '@/components/bridge/RegistryCheck';
import { SAMPLES } from '@/api/engine-samples';
import { COMPETITOR_INPUT, DEMO_INPUT, generateLeads } from '@/api/mock/demo-inputs';
import { engine, engineSnapshot, startHarness } from './bridge-helpers';
import { enginePresent, needEngine } from './engine-presence';

/** A fetch made of node:http, sending the Origin a browser on the app's page would send. */
function browserLikeFetch(origin = 'http://localhost:8080') {
  return (url: string, init: RequestInit): Promise<Response> => new Promise((ok, fail) => {
    const u = new URL(url);
    const headers: Record<string, string> = { ...(init.headers as Record<string, string>), Origin: origin };
    const body = typeof init.body === 'string' ? init.body : undefined;
    if (body !== undefined) headers['Content-Length'] = String(Buffer.byteLength(body));
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname, method: init.method ?? 'GET', headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const h = new Headers();
        for (const [k, v] of Object.entries(res.headers)) if (typeof v === 'string') h.set(k, v);
        ok(new Response(Buffer.concat(chunks), { status: res.statusCode, headers: h }));
      });
    });
    req.on('error', fail);
    init.signal?.addEventListener('abort', () => req.destroy(new Error('aborted')));
    if (body !== undefined) req.write(body);
    req.end();
  });
}

describe('app bridge client against the real bridge and engine', () => {
  let port = 0;
  let stop = () => {};
  let client: BridgeClient;
  let before: ReturnType<typeof engineSnapshot> | null = null;

  beforeAll(async () => {
    if (!enginePresent) return;
    before = engineSnapshot();
    const h = await startHarness();
    port = h.port;
    stop = () => h.child.kill();
    client = createBridgeClient(`http://127.0.0.1:${port}`, browserLikeFetch());
  }, 30000);
  afterAll(() => stop());

  it('status: the real engine commit, stage 1, nothing live', async (ctx) => {
    needEngine(ctx);
    const r = await client.getStatus();
    expect(r.data.engineCommit).toBe(before!.head);
    expect(r.engineCommit).toBe(before!.head);
    expect(r.data).toMatchObject({ approvedStage: 1, lockedStages: [2, 3, 4, 5], live: false, liveProviders: 0 });
    expect(r.approvedStage).toBe(1);
  });

  it('agents: the engine registry, and the app copy matches it exactly', async (ctx) => {
    needEngine(ctx);
    const r = await client.getAgents();
    expect(Object.keys(r.data.roles)).toHaveLength(14);
    expect(r.data.registryProblems).toEqual([]);
    expect(registryDifferences(r.data.roles)).toEqual([]);
  });

  it('tasks: the order from the engine orchestrator plan()', async (ctx) => {
    needEngine(ctx);
    const r = await client.getTasks();
    const expected = engine<Record<string, string[]>>(`const r = await mod('src/orchestration/registry.mjs'); const o = await mod('src/orchestration/orchestrator.mjs');
      return Object.fromEntries(Object.keys(r.TASKS).map((n) => [n, o.plan(n)]));`);
    expect(Object.fromEntries(Object.entries(r.data.tasks).map(([n, t]) => [n, t.order]))).toEqual(expected);
  });

  it('skills: the 8 foundation skills', async (ctx) => {
    needEngine(ctx);
    const r = await client.getSkills();
    expect(r.data.foundationSkills).toHaveLength(8);
    expect(r.data.foundationSkills.find((s) => s.id === 'advertising-copy')?.title).toBe('Advertising copy');
  });

  it('validate: every invented example the Engine page offers is accepted by the engine; a broken one is not', async (ctx) => {
    needEngine(ctx);
    const examples = { 'research-input': DEMO_INPUT, 'research-output': SAMPLES.research.data, 'audience-plan': SAMPLES.plans['4:60'].data, 'competitor-input': COMPETITOR_INPUT, 'lead-input': { leads: generateLeads() } } as const;
    for (const [type, item] of Object.entries(examples)) {
      const r = await client.validate(type as keyof typeof examples, item);
      expect(r.data, type).toMatchObject({ type, ok: true, errorCount: 0 });
    }
    const broken = await client.validate('research-input', { product: '' });
    expect(broken.data.ok).toBe(false);
    expect(broken.data.errors.length).toBeGreaterThan(0);
  });

  it('engine mode: getSystemStatus comes from the real bridge', async (ctx) => {
    needEngine(ctx);
    const r = await new EngineApi(`http://127.0.0.1:${port}`, client).getSystemStatus();
    expect(r.data).toMatchObject({ mode: 'http', engineConnected: true, approvedStage: 1, liveProviders: 0 });
    expect(r.kind).toBe('engine-placeholder');
  });

  it('the same client opened from any other page origin is refused', async (ctx) => {
    needEngine(ctx);
    for (const origin of ['http://127.0.0.1:8080', 'http://localhost:4173', 'http://evil.test']) {
      await expect(createBridgeClient(`http://127.0.0.1:${port}`, browserLikeFetch(origin)).getStatus()).rejects.toMatchObject({ code: 'not-connected', message: expect.stringContaining('refused') });
    }
  });

  it('Step 3D prototype: the client reads every analyzer, checks engine formats, and refuses unknown routes', async (ctx) => {
    needEngine(ctx);
    const lq = await client.analyze('/analyze/leads', { leads: generateLeads() });
    expect((lq.data.result as { type: string }).type).toBe('ai-collector-lead-quality');
    const comp = await client.analyze('/analyze/competitors', COMPETITOR_INPUT);
    expect(comp.data.engineFunction).toBe('analyzeCompetitors');
    const plan = await client.analyze('/plan/audience', { research: SAMPLES.research.data, targetCost: 60 });
    expect((plan.data.result as { type: string }).type).toBe('ai-collector-meta-audience-plan');
    const sim = await client.analyze('/orchestrator/simulate', { task: 'lead-review' });
    expect((sim.data.result as { decision: string }).decision).toBe('ready-for-owner-review');
    await expect(client.analyze('/analyze/leads', { leads: [{ id: 'x' }] })).rejects.toMatchObject({ code: 'invalid-input' });
    await expect(client.analyze('/research', DEMO_INPUT)).rejects.toMatchObject({ code: 'locked' });
    await expect(client.analyze('/nope' as never, DEMO_INPUT)).rejects.toMatchObject({ code: 'not-offered' });
  });

  it('leaves the engine unchanged', (ctx) => {
    needEngine(ctx);
    expect(engineSnapshot()).toEqual(before);
  });
});
