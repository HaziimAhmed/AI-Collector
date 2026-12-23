// Phase 2: the saved engine samples, and the app logic that is still duplicated.
//
// App-only checks run always. Checks that need the engine repository are
// SKIPPED (never passed) when it is missing, and FAIL under REQUIRE_ENGINE=1
// (npm run test:contract).
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SAMPLES, type EngineSample } from '@/api/engine-samples';
import { MockApi } from '@/api/mock/mockClient';
import { validateResearchInput } from '@/api/mock/logic';
import { DEMO_NOW, generateAdRows, generateDaily, TARGET_COST } from '@/api/mock/demo-inputs';
import { ENGINE_CONTRACTS, type ResearchInput } from '@/api/types';
import { ENGINE_ROOT, needEngine } from './engine-presence';
// @ts-expect-error plain JavaScript module without types
import { engineFingerprint } from '../../scripts/engine-fingerprint.mjs';

const APP = resolve(__dirname, '../..');
const mod = (rel: string) => JSON.stringify(pathToFileURL(resolve(ENGINE_ROOT, rel)).href);

/** Runs `body` in a separate Node process that imports only engine modules. */
function engine<T>(body: string, input: unknown = null): T {
  const script = `
    const input = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
    (async () => { ${body} })().then((r) => process.stdout.write(JSON.stringify(r)), (e) => { console.error(e); process.exit(1); });`;
  return JSON.parse(execFileSync(process.execPath, ['-e', script], { input: JSON.stringify(input), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })) as T;
}

/** Every saved sample, with a readable name. */
function allSamples(): [string, EngineSample<unknown>][] {
  const s = SAMPLES as unknown as Record<string, unknown>;
  const out: [string, EngineSample<unknown>][] = [];
  for (const [key, value] of Object.entries(s)) {
    if (key === 'about') continue;
    const v = value as Record<string, unknown>;
    if ('kind' in v && 'data' in v) out.push([key, v as unknown as EngineSample<unknown>]);
    else for (const [k, inner] of Object.entries(v)) out.push([`${key}.${k}`, inner as EngineSample<unknown>]);
  }
  return out;
}

describe('engine samples: labels (no engine needed)', () => {
  it('every sample is labelled engine output with placeholder agents, never Live', () => {
    expect(SAMPLES.about).toMatchObject({ kind: 'engine-placeholder', live: false });
    expect(SAMPLES.about.engineApprovedStage).toBeLessThan(2);
    const list = allSamples();
    expect(list).toHaveLength(27); // research, 12 plans, competitors, 2 lead quality, recommendations, 4 reports, 3 runs, 3 ad advice
    for (const [name, sample] of list) {
      expect(sample.kind, name).toBe('engine-placeholder');
      expect(sample.live, name).toBe(false);
      expect(typeof sample.producedBy, name).toBe('string');
    }
  });

  it('nothing in the samples claims to be live or published', () => {
    const text = JSON.stringify(SAMPLES);
    expect(text).not.toMatch(/"live":\s*true/);
    expect(text).not.toMatch(/"published":\s*true/);
    for (const run of Object.values(SAMPLES.orchestration)) expect(run.data).toMatchObject({ live: false, published: false });
  });

  it('every sample with an engine format has the supported version', () => {
    for (const [name, sample] of allSamples()) {
      const d = sample.data as { type?: string; version?: number };
      if (d.type?.startsWith('ai-collector-') && d.type in ENGINE_CONTRACTS) expect(d.version, name).toBe(ENGINE_CONTRACTS[d.type as keyof typeof ENGINE_CONTRACTS]);
    }
  });

  it('the demo client serves the samples unchanged', async () => {
    const api = new MockApi(() => 'normal');
    expect((await api.getLatestResearch()).data).toEqual(SAMPLES.research.data);
    expect((await api.getCompetitorAnalysis()).data).toEqual(SAMPLES.competitors.data);
    expect((await api.getLeadQuality()).data).toEqual(SAMPLES.leadQuality.data);
    expect((await api.getRecommendations()).data).toEqual(SAMPLES.recommendations.data);
    expect((await api.proposeAudienceTests({ targetCost: 60, maxAdSets: 2 })).data).toEqual(SAMPLES.plans['2:60'].data);
    expect((await api.simulateTask('lead-review')).data).toEqual(SAMPLES.orchestration['lead-review'].data);
    expect((await api.getRun('run-004')).data.report).toEqual(SAMPLES.reports['run-004'].data);
    expect((await new MockApi(() => 'empty').getLeadQuality()).data).toEqual(SAMPLES.leadQualityEmpty.data);
  });

  it('lead quality intervals from the engine contain the rate', () => {
    for (const s of SAMPLES.leadQuality.data.adSets) {
      if (s.interval && s.qualifiedRate !== null) {
        expect(s.interval[0]).toBeLessThanOrEqual(s.qualifiedRate);
        expect(s.interval[1]).toBeGreaterThanOrEqual(s.qualifiedRate);
      }
    }
  });
});

describe('engine samples: made by the engine', () => {
  it('regenerating them with the engine gives exactly the saved file', (ctx) => {
    needEngine(ctx);
    const out = execFileSync(process.execPath, [resolve(APP, 'scripts/generate-engine-samples.mjs'), '--check'], { encoding: 'utf8', env: { ...process.env, AI_COLLECTOR_ENGINE: ENGINE_ROOT } });
    expect(out).toMatch(/up to date/);
  });

  it('the saved file names the engine version it came from', (ctx) => {
    needEngine(ctx);
    expect(SAMPLES.about.engineFingerprint).toBe(engineFingerprint(ENGINE_ROOT));
  });

  it('the engine\'s own checkers accept the research and every plan', (ctx) => {
    needEngine(ctx);
    const errors = engine<string[]>(`
      const r = await import(${mod('src/intel/research.mjs')});
      const p = await import(${mod('src/intel/meta-tests.mjs')});
      const now = new Date(input.now);
      const out = [...r.validateResearchOutput(input.research, { now }).errors];
      for (const [k, plan] of Object.entries(input.plans)) out.push(...p.validateAudiencePlan(plan).errors.map((e) => k + ' ' + e));
      return out;`, { now: DEMO_NOW, research: SAMPLES.research.data, plans: Object.fromEntries(Object.entries(SAMPLES.plans).map(([k, v]) => [k, v.data])) });
    expect(errors).toEqual([]);
  });

  it('every sample format and version matches the engine module that made it', (ctx) => {
    needEngine(ctx);
    const engineTypes = engine<Record<string, number>>(`
      const out = {};
      for (const f of ['research', 'meta-tests', 'competitors', 'leads', 'recommend', 'report']) {
        const m = await import(${mod('src/intel/')}.replace(/\\/?$/, '/') + f + '.mjs'); out[m.TYPE] = m.VERSION;
      }
      return out;`);
    for (const [name, sample] of allSamples()) {
      const d = sample.data as { type?: string; version?: number };
      if (name.startsWith('orchestration.') || name.startsWith('adsAdvice.')) continue; // a run report / ads rules list, not an intel format
      expect(engineTypes[d.type!], name).toBe(d.version);
    }
  });
});

describe('the app computes no engine result itself', () => {
  it('the Performance page advice is the engine ads rules output (no app copy of the rules)', async (ctx) => {
    needEngine(ctx);
    for (const range of [7, 14, 30]) {
      const rows = generateAdRows(generateDaily(range));
      const engineOut = engine<unknown[]>(`
        const r = await import(${mod('src/modules/ads/rules.js')});
        const m = await import(${mod('src/modules/ads/metrics.js')});
        return input.rows.map((row) => { const ad = m.adMetrics({ ...row, kind: 'lead' }); return { adset: row.adset, ...r.suggest(ad, input.t), warnings: r.warnings(ad) }; });`, { rows, t: TARGET_COST });
      expect(SAMPLES.adsAdvice[String(range)].data, `range ${range}`).toEqual(engineOut);
      const served = (await new MockApi().getAdsPerformance(range)).data.rows.map((r) => r.advice);
      expect(served).toEqual(engineOut);
    }
  });

  it('demo mode never builds a plan itself: other target costs are not offered', async () => {
    await expect(new MockApi().proposeAudienceTests({ targetCost: 37.5 })).rejects.toMatchObject({ code: 'not-offered' });
  });

  it('validateResearchInput (research form) agrees with the engine', (ctx) => {
    needEngine(ctx);
    const ok: ResearchInput = { product: 'a', objective: 'b', market: 'c', geography: ['Egypt'] };
    const inputs: ResearchInput[] = [
      ok, { ...ok, context: 'Short note.' }, { ...ok, product: '' }, { ...ok, objective: '   ' }, { ...ok, geography: [] },
      { ...ok, geography: Array.from({ length: 21 }, (_, i) => `g${i}`) }, { ...ok, geography: [' '] }, { ...ok, product: 'x'.repeat(501) },
      { ...ok, context: 'x'.repeat(2001) }, { ...ok, product: 'mail me: a@b.co' }, { ...ok, market: 'call +20 100 123 4567' },
    ];
    const engineOut = engine<{ ok: boolean; personal: boolean; fields: string[] }[]>(`
      const r = await import(${mod('src/intel/research.mjs')});
      return input.map((i) => { const e = r.validateResearchInput(i).errors;
        return { ok: e.length === 0, personal: e.some((x) => /personal data/.test(x)), fields: e.filter((x) => !/personal data/.test(x)).map((x) => x.split(':')[0].replace(/^input\\./, '')).sort() }; });`, inputs);
    const appOut = inputs.map((i) => { const e = validateResearchInput(i);
      return { ok: e.length === 0, personal: e.some((x) => /personal data/.test(x)), fields: e.filter((x) => !/personal data/.test(x)).map((x) => x.split(':')[0]).sort() }; });
    expect(appOut).toEqual(engineOut);
  });
});
