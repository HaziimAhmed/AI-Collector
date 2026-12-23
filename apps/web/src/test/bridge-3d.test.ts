// Step 3D PROTOTYPE (isolated copy only): the engine analyzers behind the bridge.
// Every answer is compared with the engine's own function run directly.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SAMPLES } from '@/api/engine-samples';
import { COMPETITOR_INPUT, DEMO_INPUT, TARGET_COST, generateAdRows, generateDaily, generateLeads } from '@/api/mock/demo-inputs';
import { call, engine, engineSnapshot, postJson, startHarness, type Reply } from './bridge-helpers';
import { enginePresent, needEngine } from './engine-presence';

const strip = (v: unknown) => JSON.parse(JSON.stringify(v, (k, x) => (k === 'generatedAt' || k === 'id' && typeof x === 'string' && /^rec-\d+$/.test(x) ? undefined : x)));

describe('Step 3D prototype: engine analyzers via the bridge', () => {
  let port = 0;
  let stop = () => {};
  let before: ReturnType<typeof engineSnapshot> | null = null;
  const post = (path: string, value: unknown) => call(port, { method: 'POST', path, body: JSON.stringify(value), headers: { 'Content-Type': 'application/json' } });
  const replies: Reply[] = [];
  const track = async (p: Promise<Reply>) => { const r = await p; replies.push(r); return r; };

  beforeAll(async () => {
    if (!enginePresent) return;
    before = engineSnapshot();
    const h = await startHarness({ ANTHROPIC_API_KEY: 'sk-ant-FAKE-must-not-leak' });
    port = h.port;
    stop = () => h.child.kill();
  }, 30000);
  afterAll(() => stop());

  const leads = generateLeads();
  const adRows = generateAdRows(generateDaily(30)).map((r) => ({ ...r, kind: 'lead' }));

  it('competitors and leads equal the engine functions', async (ctx) => {
    needEngine(ctx);
    const c = (await track(post('/analyze/competitors', COMPETITOR_INPUT))).json();
    expect(c).toMatchObject({ engineFunction: 'analyzeCompetitors', live: false });
    const cDirect = engine(`const m = await mod('src/intel/competitors.mjs'); return m.analyzeCompetitors(input, { now: new Date() });`, COMPETITOR_INPUT);
    expect(strip(c.result)).toEqual(strip(cDirect));
    const l = (await track(post('/analyze/leads', { leads }))).json();
    const lDirect = engine(`const m = await mod('src/intel/leads.mjs'); return m.analyzeLeadQuality(input, { now: new Date() });`, { leads });
    expect(l.result.type).toBe('ai-collector-lead-quality');
    expect(strip(l.result)).toEqual(strip(lDirect));
  });

  it('a lead outcomes CSV is read by the engine CSV reader and gives the same lead quality as the list', async (ctx) => {
    needEngine(ctx);
    const csv = ['id,adSet,receivedAt,outcome,budgetFit,timeline', ...leads.map((l) => [l.id, l.adSet, l.receivedAt, l.outcome, l.answers.budgetFit, l.answers.timeline].join(','))].join('\n');
    const fromCsv = (await track(post('/analyze/leads', { csv }))).json();
    const fromList = (await post('/analyze/leads', { leads })).json();
    expect(strip(fromCsv.result)).toEqual(strip(fromList.result));
    const missing = await track(post('/analyze/leads', { csv: 'id,adSet\nL-1,x' }));
    expect(missing.status).toBe(400);
    expect(missing.json().error.details).toEqual(['missing column: receivedAt', 'missing column: outcome']);
    const personal = await track(post('/analyze/leads', { csv: 'id,adSet,receivedAt,outcome,budgetFit,timeline\nperson@example.com,x,2026-01-01T00:00:00Z,won,yes,now' }));
    expect(personal.status).toBe(400);
    expect(personal.body).not.toContain('person@example.com');
    expect((await track(post('/analyze/leads', { csv: 'id\n1', extra: 1 }))).status).toBe(400);
  });

  it('audience plan, recommendations and report equal the engine functions', async (ctx) => {
    needEngine(ctx);
    const research = SAMPLES.research.data;
    const p = (await track(post('/plan/audience', { research, targetCost: TARGET_COST, maxAdSets: 3 }))).json();
    const pDirect = engine(`const m = await mod('src/intel/meta-tests.mjs'); return m.proposeAudienceTests(input, { targetCost: ${TARGET_COST}, maxAdSets: 3, now: new Date() });`, research);
    expect(strip(p.result)).toEqual(strip(pDirect));
    const lq = (await post('/analyze/leads', { leads })).json().result;
    const r = (await track(post('/recommend', { plan: p.result, adRows, leadQuality: lq, targetCost: TARGET_COST }))).json();
    expect(r.engineFunction).toBe('buildRecommendations');
    const rDirect = engine(`const m = await mod('src/intel/recommend.mjs'); return m.buildRecommendations(input, { now: new Date() });`, { plan: p.result, adRows, leadQuality: lq, targetCost: TARGET_COST });
    expect(strip(r.result)).toEqual(strip(rDirect));
    const rep = (await track(post('/report', { parts: { research, plan: p.result, leadQuality: lq, recommendations: r.result }, title: 'Invented demo report' }))).json();
    expect(rep.result).toMatchObject({ type: 'ai-collector-report', version: 1 });
  });

  it('performance: an Ads Manager CSV export is read and judged by the engine ads module', async (ctx) => {
    needEngine(ctx);
    const csv = ['Campaign name,Ad set name,Amount spent (EGP),Results,Result type,Impressions,Link clicks,Reach',
      'Invented campaign,Set A,300,12,Leads,20000,300,9000', 'Invented campaign,Set B,500,0,Leads,30000,150,10000'].join('\n');
    const r = await track(post('/analyze/performance', { csv, targetCost: 40 }));
    expect(r.status).toBe(200);
    const v = r.json().result;
    expect(v.currency).toBe('EGP');
    expect(v.rows.map((x: { adset: string; suggestion: { action: string } }) => [x.adset, x.suggestion.action])).toEqual([['Set A', 'keep'], ['Set B', 'stop']]);
    const direct = engine<{ action: string }[]>(`const rep = await mod('src/modules/ads/report.js'); const met = await mod('src/modules/ads/metrics.js'); const rules = await mod('src/modules/ads/rules.js');
      const rows = met.fillKinds(rep.readReport(input).rows).map(met.adMetrics); return rows.map((x) => rules.suggest(x, 40));`, csv);
    expect(v.rows.map((x: { suggestion: unknown }) => x.suggestion)).toEqual(direct);
    expect((await track(post('/analyze/performance', { csv: 'a,b\n1,2', targetCost: 40 }))).status).toBe(400);
  });

  it('engine refusals come back as 400 with the engine reasons; research is locked at Stage 1', async (ctx) => {
    needEngine(ctx);
    const bad = await track(post('/analyze/leads', { leads: [{ id: 'x' }] }));
    expect(bad.status).toBe(400);
    expect(bad.json().error.details.length).toBeGreaterThan(0);
    const unknown = await track(post('/plan/audience', { research: {}, extra: 1 }));
    expect(unknown.status).toBe(400);
    const locked = await track(post('/research', DEMO_INPUT));
    expect(locked.status).toBe(423);
    expect(locked.json().error.code).toBe('locked');
    expect((await track(post('/research', { product: '' }))).status).toBe(400);
  });

  it('orchestrator: the engine run() with the offline runner, for all three tasks', async (ctx) => {
    needEngine(ctx);
    const decisions: Record<string, string> = {};
    for (const task of ['audience-plan', 'lead-review', 'performance-report']) {
      const r = (await track(post('/orchestrator/simulate', { task }))).json();
      expect(r).toMatchObject({ engineFunction: 'orchestrator.run', live: false });
      expect(r.result).toMatchObject({ task, live: false, published: false });
      decisions[task] = r.result.decision;
      if (process.env.SHOW_REASONS) console.log('REASONS', task, r.result.decision, JSON.stringify(r.result.reasons), JSON.stringify(r.result.privacy));
    }
    // The engine privacy fix (ea6aa0d) is committed, so every task reaches owner review.
    expect(decisions).toEqual({ 'audience-plan': 'ready-for-owner-review', 'lead-review': 'ready-for-owner-review', 'performance-report': 'ready-for-owner-review' });
    expect((await track(post('/orchestrator/simulate', { task: 'x' }))).status).toBe(400);
    expect((await track(post('/orchestrator/simulate', { task: 'audience-plan', brief: {} }))).status).toBe(400); // Q6: no user briefs
  });

  it('parity: the engine decision in engine mode equals the saved demo sample for every task (one shared offline runner)', async (ctx) => {
    needEngine(ctx);
    for (const task of ['audience-plan', 'lead-review', 'performance-report'] as const) {
      const live = (await post('/orchestrator/simulate', { task })).json().result;
      const saved = SAMPLES.orchestration[task].data;
      for (const key of ['task', 'order', 'status', 'calls', 'decision', 'reasons', 'privacy', 'live', 'published'] as const) {
        expect(live[key], `${task}.${key}`).toEqual((saved as unknown as Record<string, unknown>)[key]);
      }
    }
  });

  it('size limits: 64 KB on small routes, 1 MB on export routes', async (ctx) => {
    needEngine(ctx);
    const big = { leads: Array.from({ length: 3000 }, (_, i) => ({ ...leads[i % leads.length], id: `l${i}` })) };
    expect(JSON.stringify(big).length).toBeGreaterThan(64 * 1024);
    expect((await post('/analyze/leads', big)).status).toBe(200);
    const comp = { ...COMPETITOR_INPUT, pad: 'x'.repeat(70 * 1024) };
    expect((await post('/analyze/competitors', comp)).status).toBe(413);
  });

  it('all Step 3a/3b gate rules still apply to the new routes', async (ctx) => {
    needEngine(ctx);
    for (const path of ['/analyze/leads', '/recommend', '/orchestrator/simulate']) {
      expect((await call(port, { method: 'POST', path, body: '{}', headers: { 'Content-Type': 'application/json', Origin: 'http://evil.test' } })).status).toBe(403);
      expect((await call(port, { method: 'POST', path, body: '{}', headers: { 'Content-Type': 'application/json', 'X-AI-Collector-Client': undefined } })).status).toBe(403);
      expect((await call(port, { method: 'GET', path })).status).toBe(405);
      expect((await call(port, { method: 'POST', path, body: '{}', headers: { 'Content-Type': 'text/plain' } })).status).toBe(415);
    }
    expect((await postJson(port, 'research-input', DEMO_INPUT)).json().ok).toBe(true);
  });

  it('no answer leaks a secret or claims live; the engine is unchanged', (ctx) => {
    needEngine(ctx);
    for (const r of replies) {
      expect(r.body).not.toContain('sk-ant-FAKE');
      expect(r.body).not.toMatch(/"live":\s*true/);
      expect(r.headers['x-ai-collector-live']).toBe('false');
    }
    expect(engineSnapshot()).toEqual(before);
  });
});
