// Contract tests: the app's data must match the engine's real formats.
// The engine's OWN checkers judge the app's demo data, in a separate Node
// process that only imports engine modules (no network, no AI, no writes).
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MockApi } from '@/api/mock/mockClient';
import { ENGINE_CONTRACTS, type ResearchInput } from '@/api/types';
import { TASKS } from '@/api/registry';
import { ENGINE_ROOT, needEngine } from './engine-presence';

const mod = (rel: string) => JSON.stringify(pathToFileURL(resolve(ENGINE_ROOT, rel)).href);

/** Runs a script in Node with `input` (JSON) and returns its JSON output. */
function engine<T>(body: string, input: unknown = null): T {
  const script = `
    const input = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
    (async () => { ${body} })().then((r) => process.stdout.write(JSON.stringify(r)), (e) => { console.error(e); process.exit(1); });`;
  return JSON.parse(execFileSync(process.execPath, ['-e', script], { input: JSON.stringify(input), encoding: 'utf8' })) as T;
}

const api = new MockApi(() => 'normal');

describe('engine contracts (src/intel/*.mjs)', () => {
  it('format names and versions match the engine', (ctx) => {
    needEngine(ctx);
    const files = ['research', 'meta-tests', 'competitors', 'leads', 'recommend', 'report'];
    const engineContracts = engine<Record<string, number>>(`
      const out = {};
      for (const u of ${JSON.stringify(files.map((f) => pathToFileURL(resolve(ENGINE_ROOT, `src/intel/${f}.mjs`)).href))}) { const m = await import(u); out[m.TYPE] = m.VERSION; }
      return out;`);
    expect(engineContracts).toEqual(ENGINE_CONTRACTS);
  });

  it('every demo answer names its engine format and version', async () => {
    const results = await Promise.all([
      api.getLatestResearch(), api.proposeAudienceTests({ targetCost: 60 }), api.getCompetitorAnalysis(),
      api.getLeadQuality(), api.getRecommendations(),
    ]);
    const types = results.map((r) => r.meta.type);
    expect(types).toEqual(['ai-collector-audience-research', 'ai-collector-meta-audience-plan', 'ai-collector-competitor-analysis',
      'ai-collector-lead-quality', 'ai-collector-campaign-recommendations']);
    for (const r of results) {
      expect(r.meta.version).toBe(ENGINE_CONTRACTS[r.meta.type!]);
      expect(r.kind).toBe('engine-placeholder'); // saved engine samples (Phase 2)
    }
    const runs = await api.listRuns();
    const run = await api.getRun(runs.data[0].id);
    expect(run.data.report).toMatchObject({ type: 'ai-collector-report', version: 1 });
  });

  it('the engine accepts the demo research document', async (ctx) => {
    needEngine(ctx);
    const doc = (await api.getLatestResearch()).data;
    const errors = engine<string[]>(`const m = await import(${mod('src/intel/research.mjs')}); return m.validateResearchOutput(input).errors;`, doc);
    expect(errors).toEqual([]);
  });

  it('the engine accepts the demo audience test plan', async (ctx) => {
    needEngine(ctx);
    const plan = (await api.proposeAudienceTests({ targetCost: 60 })).data;
    const errors = engine<string[]>(`const m = await import(${mod('src/intel/meta-tests.mjs')}); return m.validateAudiencePlan(input).errors;`, plan);
    expect(errors).toEqual([]);
  });

  it('the research input has the engine\'s fields and passes its check', (ctx) => {
    needEngine(ctx);
    const sample: Required<ResearchInput> = { product: 'Online photography course', objective: 'Find audiences to test', market: 'Beginner photographers', geography: ['EG'], context: 'Invented test input.' };
    const out = engine<{ keys: string[]; errors: string[] }>(`const m = await import(${mod('src/intel/research.mjs')}); return { keys: m.INPUT_KEYS, errors: m.validateResearchInput(input).errors };`, sample);
    expect(Object.keys(sample).sort()).toEqual([...out.keys].sort());
    expect(out.errors).toEqual([]);
  });

  it('the app\'s task names are exactly the engine\'s tasks', (ctx) => {
    needEngine(ctx);
    const tasks = engine<string[]>(`const m = await import(${mod('src/orchestration/registry.mjs')}); return Object.keys(m.TASKS);`);
    expect(Object.keys(TASKS).sort()).toEqual([...tasks].sort());
  });

  it('the engine keeps Stage 2 to 5 locked (read only)', (ctx) => {
    needEngine(ctx);
    const stage = engine<number>(`const m = await import(${mod('engine/policy.mjs')}); return m.POLICY.approvedStage;`);
    expect(stage).toBeLessThan(2);
  });
});
