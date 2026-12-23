import type {
  Agent, AdsPerformance, ApiResult, AudiencePlan, AudienceResearch, CompetitorAnalysis,
  DashboardSummary, LeadQuality, OrchestrationRun, PlanOptions, Recommendations, ResearchInput,
  ResearchRun, Skill, SystemStatus, TaskName, UserAccess,
} from './types';

/**
 * The one interface every screen uses. Today it is answered by the mock client
 * (simulated data). Later an HTTP client that talks to the engine's local bridge
 * implements the same interface, and no screen has to change.
 *
 * Nothing here can publish, spend, change ads or search the web: there is no
 * method for it. Approval of ad actions happens outside this app.
 */
export interface AiCollectorApi {
  getSystemStatus(): Promise<ApiResult<SystemStatus>>;
  getDashboard(): Promise<ApiResult<DashboardSummary>>;

  /** Stage 2 research. Simulated until the owner approves live research. */
  runResearch(input: ResearchInput): Promise<ApiResult<AudienceResearch>>;
  getLatestResearch(): Promise<ApiResult<AudienceResearch | null>>;

  proposeAudienceTests(options: PlanOptions): Promise<ApiResult<AudiencePlan>>;
  getCompetitorAnalysis(): Promise<ApiResult<CompetitorAnalysis>>;
  getLeadQuality(): Promise<ApiResult<LeadQuality>>;
  getAdsPerformance(rangeDays: number): Promise<ApiResult<AdsPerformance>>;
  getRecommendations(): Promise<ApiResult<Recommendations>>;

  listAgents(): Promise<ApiResult<Agent[]>>;
  /** Plans and "runs" a task with stand-in agents. live and published stay false. */
  simulateTask(task: TaskName): Promise<ApiResult<OrchestrationRun>>;
  listSkills(): Promise<ApiResult<Skill[]>>;

  listRuns(): Promise<ApiResult<ResearchRun[]>>;
  getRun(id: string): Promise<ApiResult<ResearchRun>>;

  listUsers(): Promise<ApiResult<UserAccess[]>>;
}

/** A clear error the screens can show. `code` drives the message shown. */
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly code: 'invalid-input' | 'privacy' | 'not-found' | 'not-connected' | 'locked' | 'unavailable' | 'version-mismatch' | 'not-offered',
    public readonly details: string[] = [],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** No engine project is chosen (or the remembered one is gone). Screens show a friendly "start here" step instead of an error. */
export class NoProjectError extends ApiError {
  constructor(message: string) {
    super(message, 'not-found');
    this.name = 'NoProjectError';
  }
}
