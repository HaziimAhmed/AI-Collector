// Engine mode (VITE_API_MODE=http): the app's API answered by the local bridge,
// through the ONE bridge client (bridgeClient.ts). There is no second transport.
//
// Where the data comes from:
//   - status, agents, skills: the engine's own facts (agents and skills only when
//     the app's catalogue matches the engine registry exactly);
//   - competitors, leads, performance, recommendations, research, reports: the
//     newest result of that kind SAVED in the owner's chosen engine project
//     (saved from Engine analysis; nothing is saved automatically);
//   - audience plans: the engine plans from the newest saved research document;
//   - orchestrator runs: the engine's own run() with the offline stand-ins;
//   - research runs: always locked (Stage 2).
// Nothing here ever falls back to demo data: with no project or nothing saved, the
// screen says so. It sends no keys or tokens: the browser must never hold secrets.

import { ApiError, NoProjectError, type AiCollectorApi } from '../client';
import { buildMeta } from '../labels';
import { buildAgents, SKILLS } from '../registry';
import { countLabels } from '../mock/mockClient';
import type {
  AdRow, AdsPerformance, ApiResult, AudiencePlan, AudienceResearch, CompetitorAnalysis, DashboardSummary, LeadQuality,
  OrchestrationRun, PlanOptions, Recommendations, Report, ResearchInput, ResearchRun, SystemStatus, TaskName,
} from '../types';
import { createBridgeClient, type BridgeAnswer, type BridgeClient, type StoreItem } from './bridgeClient';
import { getActiveProject, setActiveProject } from './activeProject';
import { registryDifferences } from '@/components/bridge/RegistryCheck';

/** The performance view the bridge builds from the engine ads module. */
interface PerformanceView {
  type: 'ai-collector-app-performance-view'; currency: string;
  rows: (AdRow & { suggestion: { action: string; reason: string }; warnings: string[] })[];
}

export const NO_PROJECT = 'No engine project is chosen. Choose or create one on the Engine analysis page. No demo data is shown instead.';
export const nothingSaved = (what: string) => `Nothing saved yet: ${what}. Analyse your files on the Engine analysis page and press Save. No demo data is shown instead.`;

/** Labels a bridge answer honestly: engine output, never Live (the bridge always says live: false). */
function engineResult<T>(data: T, answer: Pick<BridgeAnswer<unknown>, 'approvedStage'>): ApiResult<T> {
  const label = buildMeta(data, { source: 'engine', liveHeader: false, bodyLive: false, approvedStage: answer.approvedStage });
  return { data, simulated: true, source: 'engine', ...label };
}

/** Which engine task a saved report belongs to, from the parts it holds. */
export function taskOfReport(report: Report): TaskName {
  if (report.parts.includes('research') || report.parts.includes('plan') || report.parts.includes('competitors')) return 'audience-plan';
  if (report.parts.includes('leadQuality') && !report.parts.includes('recommendations')) return 'lead-review';
  return 'performance-report';
}

export class EngineApi implements AiCollectorApi {
  readonly bridge: BridgeClient;
  constructor(baseUrl: string, bridge?: BridgeClient) {
    this.bridge = bridge ?? createBridgeClient(baseUrl.replace(/\/$/, ''));
  }

  private async items(): Promise<{ items: StoreItem[]; answer: BridgeAnswer<StoreItem[]> }> {
    const projectId = getActiveProject();
    if (!projectId) throw new NoProjectError(NO_PROJECT);
    let answer: BridgeAnswer<StoreItem[]>;
    try {
      answer = await this.bridge.listItems(projectId);
    } catch (error) {
      // A project remembered by this browser may not exist in this store (another data
      // folder, or a restored backup). Forget it and ask for a project, instead of an error.
      if (error instanceof ApiError && error.code === 'invalid-input') {
        const known = await this.bridge.listProjects().then((p) => p.data.some((x) => x.id === projectId), () => true);
        if (!known) { setActiveProject(null); throw new NoProjectError(NO_PROJECT); }
      }
      throw error;
    }
    return { items: answer.data, answer };
  }

  /** The newest saved result of one engine format in the chosen project. */
  private async latest<T>(type: string, what: string): Promise<ApiResult<T>> {
    const { items, answer } = await this.items();
    const found = items.find((i) => i.type === type);
    if (!found) throw new ApiError(nothingSaved(what), 'not-found');
    return engineResult(found.result as T, answer);
  }

  async getSystemStatus(): Promise<ApiResult<SystemStatus>> {
    const answer = await this.bridge.getStatus();
    const s = answer.data;
    const data: SystemStatus = {
      mode: 'http', engineConnected: true, approvedStage: s.approvedStage ?? 0,
      lockedStages: [...s.lockedStages], permissions: { ...s.permissions }, liveProviders: 0,
    };
    return engineResult(data, answer);
  }

  async getDashboard(): Promise<ApiResult<DashboardSummary>> {
    const { items, answer } = await this.items();
    const first = <T,>(type: string) => items.find((i) => i.type === type)?.result as T | undefined;
    const research = first<AudienceResearch>('ai-collector-audience-research') ?? null;
    const perf = first<PerformanceView>('ai-collector-app-performance-view');
    const recs = first<Recommendations>('ai-collector-campaign-recommendations');
    const counts = countLabels(research);
    const reports = items.filter((i) => i.type === 'ai-collector-report');
    const runs = reports.map((i) => ({ id: i.id, title: i.title, createdAt: i.createdAt, decision: 'owner-review' as const }));
    return engineResult({
      runs: reports.length,
      findings: Object.values(counts).reduce((a, b) => a + b, 0),
      findingsByLabel: counts,
      unverifiedMetaOptions: research ? research.metaTargetingOptions.filter((o) => o.status !== 'verified').length : 0,
      openOwnerDecisions: recs?.recommendations.length ?? 0,
      spend: perf ? perf.rows.reduce((a, r) => a + (r.spend ?? 0), 0) : 0,
      results: perf ? perf.rows.reduce((a, r) => a + (r.results ?? 0), 0) : 0,
      currency: perf?.currency ?? '',
      spendTrend: [], // an Ads Manager summary export has no daily figures
      recentRuns: runs.slice(0, 4),
    }, answer);
  }

  async runResearch(input: ResearchInput): Promise<ApiResult<AudienceResearch>> {
    await this.bridge.analyze('/research', input); // the bridge answers 423 (locked) or 400 (the engine's reasons)
    throw new ApiError('Research runs need Stage 2, which is locked.', 'locked');
  }

  getLatestResearch() { return this.latest<AudienceResearch>('ai-collector-audience-research', 'a research document').then((r) => r as ApiResult<AudienceResearch | null>); }

  async proposeAudienceTests(options: PlanOptions): Promise<ApiResult<AudiencePlan>> {
    const research = await this.latest<AudienceResearch>('ai-collector-audience-research', 'a research document to plan from');
    const answer = await this.bridge.analyze('/plan/audience', { research: research.data, ...options });
    return engineResult(answer.data.result as AudiencePlan, answer);
  }

  getCompetitorAnalysis() { return this.latest<CompetitorAnalysis>('ai-collector-competitor-analysis', 'a competitor analysis'); }
  getLeadQuality() { return this.latest<LeadQuality>('ai-collector-lead-quality', 'a lead quality analysis'); }
  getRecommendations() { return this.latest<Recommendations>('ai-collector-campaign-recommendations', 'recommendations'); }

  async getAdsPerformance(rangeDays: number): Promise<ApiResult<AdsPerformance>> {
    const view = await this.latest<PerformanceView>('ai-collector-app-performance-view', 'an Ads Manager analysis');
    const rows: AdRow[] = view.data.rows.map((r) => ({
      campaign: r.campaign, adset: r.adset, spend: r.spend, results: r.results, impressions: r.impressions, clicks: r.clicks, reach: r.reach,
      advice: { adset: r.adset, action: r.suggestion.action as NonNullable<AdRow['advice']>['action'], reason: r.suggestion.reason, warnings: [...r.warnings] },
    }));
    return { ...view, data: { currency: view.data.currency, rangeDays, rows, daily: [] } };
  }

  async listAgents() {
    const answer = await this.bridge.getAgents();
    const diff = registryDifferences(answer.data.roles);
    if (diff.length) throw new ApiError('The app\'s agent catalogue differs from the engine registry, so it is not shown.', 'version-mismatch', diff);
    return engineResult(buildAgents(null), answer);
  }

  async simulateTask(task: TaskName): Promise<ApiResult<OrchestrationRun>> {
    const answer = await this.bridge.analyze('/orchestrator/simulate', { task });
    return engineResult(answer.data.result as OrchestrationRun, answer);
  }

  async listSkills() {
    const answer = await this.bridge.getSkills();
    const engineIds = new Set(answer.data.foundationSkills.map((s) => s.id));
    return engineResult(SKILLS.filter((s) => s.kind !== 'foundation-method' || engineIds.has(s.id)), answer);
  }

  private async reports(): Promise<{ runs: ResearchRun[]; answer: BridgeAnswer<StoreItem[]> }> {
    const { items, answer } = await this.items();
    const runs = items.filter((i) => i.type === 'ai-collector-report').map((i) => {
      const report = i.result as Report;
      return { id: i.id, title: i.title, task: taskOfReport(report), createdAt: i.createdAt, decision: 'owner-review' as const, errors: [], report, findingsByLabel: countLabels(null) };
    });
    return { runs, answer };
  }

  async listRuns() { const { runs, answer } = await this.reports(); return engineResult(runs, answer); }

  async getRun(id: string) {
    const { runs, answer } = await this.reports();
    const found = runs.find((r) => r.id === id);
    if (!found) throw new ApiError(`No saved report with id ${id} in this project.`, 'not-found');
    return engineResult(found, answer);
  }

  listUsers(): Promise<never> {
    return Promise.reject(new ApiError('Users: there is no sign-in service yet; the owner of this computer is the only user. No demo data is shown instead.', 'not-offered'));
  }
}
