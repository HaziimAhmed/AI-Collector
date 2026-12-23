// The offline implementation of AiCollectorApi. It never calls the network.
//
// Where the engine can produce a result, this client serves a SAVED ENGINE
// SAMPLE (src/api/engine-samples): real engine code, placeholder agents,
// invented inputs. Those answers are labelled "Engine output · placeholder
// agents". Everything the app builds itself (dashboard totals, ad charts,
// agent cards, users, empty states, results adapted to the owner's own input)
// is labelled demo data. Nothing here is ever Live.
//
// Demo states: Settings > "Demo states" stores a scenario in localStorage so
// the owner can see the loading, empty and error screens on purpose.

import { ApiError, type AiCollectorApi } from '../client';
import { buildMeta } from '../labels';
import { EVIDENCE_LABELS, type ApiResult, type AudienceResearch, type EvidenceLabel, type ResearchRun } from '../types';
import { buildAgents, SKILLS } from '../registry';
import { copy, planKey, SAMPLES } from '../engine-samples';
import { CURRENCY, DEMO_RUNS, generateAdRows, generateDaily, USERS } from './demo-inputs';
import { validateResearchInput } from './logic';

export type MockScenario = 'normal' | 'slow' | 'empty' | 'error';
export const SCENARIO_KEY = 'aic.mockScenario';

export function readScenario(): MockScenario {
  try {
    const v = globalThis.localStorage?.getItem(SCENARIO_KEY);
    // A new project starts empty (foundation rule): the demo data belongs to the demo project only.
    if (globalThis.localStorage?.getItem('aic.core.v1:activeDemo') === '0' && v !== 'error' && v !== 'slow') return 'empty';
    return v === 'slow' || v === 'empty' || v === 'error' ? v : 'normal';
  } catch {
    return 'normal';
  }
}


export function countLabels(research: AudienceResearch | null): Record<EvidenceLabel, number> {
  const counts = Object.fromEntries(EVIDENCE_LABELS.map((l) => [l, 0])) as Record<EvidenceLabel, number>;
  if (!research) return counts;
  const all = [
    ...research.marketOverview.findings, ...research.segments, ...research.painPoints, ...research.motivations,
    ...research.interestsBehaviours, ...research.metaTargetingOptions, ...research.exclusions,
  ];
  for (const f of all) counts[f.label] += 1;
  return counts;
}

/** The demo history. Each run's report is the engine's own report (a saved sample). */
function runs(): ResearchRun[] {
  return DEMO_RUNS.map((r) => ({
    id: r.id, title: r.title, task: r.task, createdAt: r.createdAt, decision: r.decision,
    errors: r.errors.map((e) => ({ ...e })),
    report: copy(SAMPLES.reports[r.id]),
    findingsByLabel: countLabels((r.parts as readonly string[]).includes('research') ? SAMPLES.research.data : null),
  }));
}

/** Which answers are saved engine samples. */
type Origin = { sample?: boolean; emptySample?: boolean };

export class MockApi implements AiCollectorApi {
  constructor(private readonly scenario: () => MockScenario = readScenario) {}

  private async reply<T>(make: () => T, empty?: () => T, origin: Origin = {}): Promise<ApiResult<T>> {
    const scenario = this.scenario();
    await new Promise((r) => setTimeout(r, scenario === 'slow' ? 2500 : 350));
    if (scenario === 'error') throw new ApiError('The simulated engine did not answer (demo error state).', 'unavailable');
    const isEmpty = scenario === 'empty' && !!empty;
    const data = isEmpty ? empty!() : make();
    const engineSample = isEmpty ? !!origin.emptySample : !!origin.sample;
    // Never Live. Saved engine samples are engine-placeholder; the rest is demo.
    return { data, simulated: true, source: 'mock', ...buildMeta(data, { source: 'mock', liveHeader: false, bodyLive: false, approvedStage: null, engineSample }) };
  }

  getSystemStatus() {
    return this.reply(() => ({
      mode: 'mock' as const, engineConnected: false, approvedStage: 1, lockedStages: [2, 3, 4, 5],
      permissions: { web: false as const, spend: false as const, publish: false as const, external: false as const }, liveProviders: 0 as const,
    }));
  }

  getDashboard() {
    const daily = generateDaily(30);
    return this.reply(() => {
      const research = SAMPLES.research.data;
      const counts = countLabels(research);
      return {
        runs: DEMO_RUNS.length as number,
        findings: Object.values(counts).reduce((a, b) => a + b, 0),
        findingsByLabel: counts,
        unverifiedMetaOptions: research.metaTargetingOptions.filter((o) => o.status !== 'verified').length,
        openOwnerDecisions: SAMPLES.recommendations.data.recommendations.length,
        spend: daily.reduce((a, d) => a + d.spend, 0),
        results: daily.reduce((a, d) => a + d.results, 0),
        currency: CURRENCY,
        spendTrend: daily.map((d) => ({ date: d.date, spend: d.spend })),
        recentRuns: runs().slice(0, 4).map(({ id, title, createdAt, decision }) => ({ id, title, createdAt, decision })),
      };
    }, () => ({
      runs: 0, findings: 0, findingsByLabel: countLabels(null), unverifiedMetaOptions: 0, openOwnerDecisions: 0,
      spend: 0, results: 0, currency: CURRENCY, spendTrend: [], recentRuns: [],
    }));
  }

  /**
   * The engine sample with the owner's own input put in. Labelled demo: the
   * engine was not run on this input (its warnings can depend on the input).
   */
  async runResearch(input: Parameters<AiCollectorApi['runResearch']>[0]) {
    const problems = validateResearchInput(input);
    if (problems.length) throw new ApiError('The research input is not valid.', 'invalid-input', problems);
    return this.reply(() => ({ ...copy(SAMPLES.research), input: { ...input }, generatedAt: new Date().toISOString() }));
  }

  getLatestResearch() { return this.reply<AudienceResearch | null>(() => copy(SAMPLES.research), () => null, { sample: true }); }

  proposeAudienceTests(options: Parameters<AiCollectorApi['proposeAudienceTests']>[0]) {
    if (options.maxAdSets !== undefined && (!Number.isInteger(options.maxAdSets) || options.maxAdSets < 1 || options.maxAdSets > 6)) {
      return Promise.reject(new ApiError('maxAdSets must be a whole number from 1 to 6.', 'invalid-input'));
    }
    if (options.targetCost !== undefined && !(options.targetCost > 0)) {
      return Promise.reject(new ApiError("targetCost must be a positive number (the owner's cost per result).", 'invalid-input'));
    }
    const saved = SAMPLES.plans[planKey(options)];
    // The app never builds plans itself (no copy of the engine rules). Other target costs
    // are planned by the engine on the Engine analysis page.
    if (!saved) return Promise.reject(new ApiError('Demo mode has engine plans for a target cost of 60 or none. For any other target cost, start the engine bridge and use Engine analysis.', 'not-offered'));
    const make = () => copy(saved);
    return this.reply(make, () => ({ ...make(), adSets: [] }), { sample: true });
  }

  getCompetitorAnalysis() {
    return this.reply(() => copy(SAMPLES.competitors), () => ({
      ...copy(SAMPLES.competitors), coverage: 'none' as const, competitors: [], themes: [], sharedThemes: [], unclaimedOwnThemes: [], rejected: [],
      warnings: ['No competitors were supplied. Nothing was analysed and nothing was invented.'],
    }), { sample: true });
  }

  getLeadQuality() {
    return this.reply(() => copy(SAMPLES.leadQuality), () => copy(SAMPLES.leadQualityEmpty), { sample: true, emptySample: true });
  }

  getAdsPerformance(rangeDays: number) {
    return this.reply(() => {
      const daily = generateDaily(rangeDays);
      const advice = SAMPLES.adsAdvice[String(rangeDays)]?.data ?? [];
      const rows = generateAdRows(daily).map((r) => ({ ...r, ...(advice.find((a) => a.adset === r.adset) ? { advice: advice.find((a) => a.adset === r.adset) } : {}) }));
      return { currency: CURRENCY, rangeDays, rows, daily };
    }, () => ({ currency: CURRENCY, rangeDays, rows: [], daily: [] }));
  }

  getRecommendations() {
    return this.reply(() => copy(SAMPLES.recommendations), () => ({ ...copy(SAMPLES.recommendations), recommendations: [] }), { sample: true });
  }

  listAgents() { return this.reply(() => buildAgents('2026-12-08T14:30:00Z')); }
  simulateTask(task: Parameters<AiCollectorApi['simulateTask']>[0]) { return this.reply(() => copy(SAMPLES.orchestration[task]), undefined, { sample: true }); }
  listSkills() { return this.reply(() => SKILLS, () => []); }
  listRuns() { return this.reply(runs, () => []); }

  async getRun(id: string) {
    const found = runs().find((r) => r.id === id);
    if (!found) throw new ApiError(`No run with id ${id}.`, 'not-found');
    return this.reply(() => found, undefined, { sample: true });
  }

  listUsers() { return this.reply(() => USERS); }
}
