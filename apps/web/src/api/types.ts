// Types that mirror the AI-Collector engine contracts (version 1).
// Sources of truth in the engine, at the top of this repository (read-only from here):
//   docs/intel-contract.md, src/intel/*.mjs, src/orchestration/{registry,orchestrator,security}.mjs
// If the engine changes a contract, change it here first; the type checker then
// shows every screen that needs updating.

// ---------- shared (src/intel/contract.mjs) ----------

/** The four evidence labels, spelled exactly as the engine defines them. */
export const EVIDENCE_LABELS = [
  'Verified Fact',
  'Platform-Verified Option',
  'Research-Based Inference',
  'Unverified Assumption',
] as const;
export type EvidenceLabel = (typeof EVIDENCE_LABELS)[number];

export const CONFIDENCE_LEVELS = ['low', 'medium', 'high'] as const;
export type Confidence = (typeof CONFIDENCE_LEVELS)[number];

export const SOURCE_KINDS = ['official-meta', 'ads-manager', 'public-web', 'ad-library', 'owner-brief'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export interface Source {
  id: string;
  kind: SourceKind;
  title: string;
  publisher: string;
  url?: string;
  /** ISO time; the engine refuses times in the future. */
  retrievedAt: string;
  /** Required ("owner") for an Ads Manager source. */
  seenBy?: 'owner';
  country?: string;
}

/** One claim. The unit every module shares (FINDING_KEYS). */
export interface Finding {
  id: string;
  statement: string;
  label: EvidenceLabel;
  confidence: Confidence;
  why: string;
  wrongIf: string;
  sourceIds: string[];
  note?: string;
  /** Present when the engine weakened the label, with the reason. */
  downgraded?: string;
}

// ---------- Stage 2 research (src/intel/research.mjs) ----------

export interface ResearchInput {
  product: string;
  objective: string;
  market: string;
  geography: string[];
  context?: string;
}

export interface Segment extends Finding {
  name: string;
}

export interface LinkedFinding extends Finding {
  segmentIds?: string[];
}

export const META_OPTION_TYPES = ['interest', 'behavior', 'demographic', 'location', 'language', 'custom-audience', 'lookalike'] as const;
export type MetaOptionType = (typeof META_OPTION_TYPES)[number];
export type MetaOptionStatus = 'verified' | 'to-verify-in-ads-manager';

export interface MetaTargetingOption extends LinkedFinding {
  optionType: MetaOptionType;
  optionName: string;
  status: MetaOptionStatus;
}

export interface TestingRecommendation {
  id: string;
  hypothesis: string;
  test: string;
  stopRule: string;
  relatedIds: string[];
  /** A test proposal is always an Unverified Assumption. */
  label: 'Unverified Assumption';
  confidence: Confidence;
  requiresOwnerApproval: true;
}

export interface AudienceResearch {
  type: 'ai-collector-audience-research';
  version: 1;
  generatedAt: string;
  input: ResearchInput;
  marketOverview: { summary: string; findings: Finding[] };
  segments: Segment[];
  painPoints: LinkedFinding[];
  motivations: LinkedFinding[];
  interestsBehaviours: LinkedFinding[];
  metaTargetingOptions: MetaTargetingOption[];
  exclusions: LinkedFinding[];
  sources: Source[];
  testingRecommendations: TestingRecommendation[];
  overall: { confidence: Confidence; rationale: string };
  rejected: { section?: string; id?: string; reason: string }[];
  warnings: string[];
}

// ---------- Meta audience plan (src/intel/meta-tests.mjs) ----------

export interface AdSetOption {
  optionId: string;
  name: string;
  type: MetaOptionType;
  label: EvidenceLabel;
  status: MetaOptionStatus;
}

export interface AdSetProposal {
  id: string;
  segmentId: string;
  name: string;
  hypothesis: string;
  options: AdSetOption[];
  exclusionIds: string[];
  changesOneThing: string;
  readyToBuild: boolean;
  blockers: string[];
  stopRule: string;
  minimumSpendBeforeJudging: number | null;
  status: 'proposal';
  requiresOwnerApproval: true;
  ownerApproval: null;
}

export interface AudiencePlan {
  type: 'ai-collector-meta-audience-plan';
  version: 1;
  generatedAt: string;
  appliesTo: { geography: string[]; product: string };
  adSets: AdSetProposal[];
  exclusions: { id: string; statement: string; label: EvidenceLabel }[];
  warnings: string[];
  approval: { required: true; note: string; neverDoneByThisSystem: string[] };
}

export interface PlanOptions {
  targetCost?: number;
  maxAdSets?: number;
}

// ---------- competitors (src/intel/competitors.mjs) ----------

export interface CompetitorObservation {
  id: string;
  statement: string;
  theme: string;
  label: EvidenceLabel;
  confidence: Confidence;
  sourceIds: string[];
  downgraded?: string;
}

export interface CompetitorAnalysis {
  type: 'ai-collector-competitor-analysis';
  version: 1;
  generatedAt: string;
  coverage: 'none' | 'partial' | 'all-with-evidence';
  competitors: { name: string; observations: CompetitorObservation[] }[];
  themes: { theme: string; competitors: string[] }[];
  sharedThemes: { theme: string; competitors: string[] }[];
  unclaimedOwnThemes: string[];
  sources: Source[];
  rejected: { competitor: string; id: string; reason: string }[];
  warnings: string[];
}

// ---------- lead quality (src/intel/leads.mjs) ----------

export const LEAD_OUTCOMES = ['qualified', 'won', 'unqualified', 'lost', 'no-answer', 'pending'] as const;
export type LeadOutcome = (typeof LEAD_OUTCOMES)[number];
export type BudgetFit = 'yes' | 'partly' | 'no' | 'unknown';
export type Timeline = 'now' | 'soon' | 'later' | 'unknown';
export type LeadVerdict = 'above-average' | 'below-average' | 'unclear' | 'not-enough-data';

/** Anonymous lead record: no name, phone or e-mail field exists. */
export interface LeadRecord {
  id: string;
  adSet: string;
  receivedAt: string;
  answers: { budgetFit: BudgetFit; timeline: Timeline };
  outcome: LeadOutcome;
}

export interface LeadSummary {
  adSet: string;
  total: number;
  decided: number;
  qualified: number;
  pending: number;
  noAnswer: number;
  qualifiedRate: number | null;
  /** 95% Wilson interval. */
  interval: [number, number] | null;
  sufficient: boolean;
  spend: number | null;
  costPerQualified: number | null;
  budgetFit: Record<BudgetFit, number>;
  timeline: Record<Timeline, number>;
  verdict?: LeadVerdict;
}

export interface LeadQuality {
  type: 'ai-collector-lead-quality';
  version: 1;
  generatedAt: string;
  minSample: number;
  overall: LeadSummary;
  adSets: (LeadSummary & { verdict: LeadVerdict })[];
  warnings: string[];
}

// ---------- recommendations (src/intel/recommend.mjs) ----------

export const RECOMMENDATION_TYPES = ['stop', 'fix', 'verify-option', 'wait', 'keep', 'test-next', 'collect-data', 'none'] as const;
export type RecommendationType = (typeof RECOMMENDATION_TYPES)[number];

export interface Recommendation {
  id: string;
  /** Advice is always an Unverified Assumption. */
  label: 'Unverified Assumption';
  isAdvice: true;
  requiresOwnerApproval: true;
  ownerApproval: null;
  type: RecommendationType;
  subject: string;
  reason: string;
  confidence: Confidence;
  basis: { fact: string; value: unknown; [extra: string]: unknown }[];
  warnings?: string[];
  why: string;
  wrongIf: string;
}

export interface Recommendations {
  type: 'ai-collector-campaign-recommendations';
  version: 1;
  generatedAt: string;
  recommendations: Recommendation[];
  approval: { required: true; note: string };
}

// ---------- reports and pipeline (src/intel/report.mjs, pipeline.mjs) ----------

export interface Report {
  type: 'ai-collector-report';
  version: 1;
  generatedAt: string;
  title: string;
  missingSections: string[];
  markdown: string;
  parts: string[];
}

export interface PipelineError {
  stage: string;
  message: string;
}

// ---------- ads performance (owner's Ads Manager export rows) ----------

/** Shape the recommendation module accepts (src/modules/ads). */
export interface AdRow {
  campaign: string;
  adset: string;
  spend: number | null;
  results: number | null;
  impressions: number | null;
  clicks: number | null;
  reach: number | null;
  /** The engine's advice for this row, when the engine produced it. */
  advice?: AdAdvice;
}

/** Advice from the engine's ads rules (src/modules/ads/rules.js) for one ad set. Advice is not approval. */
export interface AdAdvice {
  adset: string;
  action: 'stop' | 'fix' | 'keep' | 'wait' | 'none';
  reason: string;
  warnings: string[];
}

export interface DailyPoint {
  date: string;
  spend: number;
  results: number;
  impressions: number;
  clicks: number;
}

export interface AdsPerformance {
  currency: string;
  rangeDays: number;
  rows: AdRow[];
  daily: DailyPoint[];
}

// ---------- orchestration (src/orchestration/*) ----------

export const ROLE_IDS = [
  'chief-orchestrator', 'intake', 'market-research', 'competitor-analysis', 'meta-audience',
  'lead-intelligence', 'campaign-strategy', 'challenge', 'copywriter', 'qa', 'data-analyst',
  'reporting', 'security-privacy', 'code-review',
] as const;
export type RoleId = (typeof ROLE_IDS)[number];

/** LOCKED in registry.mjs: every permission is off in this build. */
export interface Permissions {
  web: false;
  spend: false;
  publish: false;
  external: false;
}
export const LOCKED_PERMISSIONS: Readonly<Permissions> = Object.freeze({ web: false, spend: false, publish: false, external: false });

export type RoleSource = 'foundation' | 'global' | 'project-new' | 'built-in';

export interface Role {
  id: RoleId;
  source: RoleSource;
  agent: string | null;
  also?: string;
  skill?: string;
  runner: boolean;
  needs: RoleId[];
  after?: RoleId[];
  reads: ('brief' | 'leads')[];
  outputType: string | null;
  reviews?: RoleId;
  job: string;
  permissions: Permissions;
}

export type TaskName = 'audience-plan' | 'lead-review' | 'performance-report';
export type RoleStatus = 'ok' | 'failed' | 'skipped' | 'blocked' | 'needs-owner-review';
export type Decision = 'blocked' | 'owner-review' | 'ready-for-owner-review';

export interface PrivacyReview {
  role: 'security-privacy';
  verdict: 'pass' | 'block';
  findings: { role: string; kind: string }[];
  scanned: string[];
}

/** What orchestrator.run() returns. live and published are always false. */
export interface OrchestrationRun {
  task: TaskName;
  order: RoleId[];
  status: Partial<Record<RoleId, RoleStatus>>;
  notes: string[];
  calls: Partial<Record<RoleId, number>>;
  privacy: PrivacyReview;
  decision: Decision;
  reasons: string[];
  live: false;
  published: false;
}

/** The twelve agents shown in the app, each mapped to a real registry role. */
export type AgentId =
  | 'chief-orchestrator' | 'market-research' | 'meta-audience' | 'competitor-analysis'
  | 'lead-intelligence' | 'campaign-strategy' | 'campaign-planner' | 'copywriter'
  | 'data-analyst' | 'quality-assurance' | 'security-privacy' | 'verification';

/** An agent is never shown as running live in this build. */
export type AgentState = 'idle-simulated' | 'offline-code' | 'not-connected';

export interface Agent {
  id: AgentId;
  roleId: RoleId;
  /** How the agent relates to the role: the role's main agent, or its "also" agent. */
  mapping: 'primary' | 'also' | 'code';
  underlyingAgent: string | null;
  role: Role;
  skills: string[];
  state: AgentState;
  lastSimulatedRun: string | null;
}

export interface Skill {
  id: string;
  title: string;
  summary: string;
  kind: 'foundation-method' | 'engine-module';
  path: string;
  usedBy: string[];
  availability: 'offline' | 'locked-until-live';
}

// ---------- history, dashboard, settings ----------

export interface ResearchRun {
  id: string;
  title: string;
  task: TaskName;
  createdAt: string;
  decision: Decision;
  errors: PipelineError[];
  report: Report;
  findingsByLabel: Record<EvidenceLabel, number>;
}

export interface DashboardSummary {
  runs: number;
  findings: number;
  findingsByLabel: Record<EvidenceLabel, number>;
  unverifiedMetaOptions: number;
  openOwnerDecisions: number;
  spend: number;
  results: number;
  currency: string;
  spendTrend: { date: string; spend: number }[];
  recentRuns: Pick<ResearchRun, 'id' | 'title' | 'createdAt' | 'decision'>[];
}

export interface SystemStatus {
  mode: 'mock' | 'http';
  engineConnected: boolean;
  /** Mirrors the engine's approvedStage. Stages 2 to 5 are locked while it is 1. */
  approvedStage: number;
  lockedStages: number[];
  permissions: Permissions;
  liveProviders: 0;
}

export interface UserAccess {
  id: string;
  displayName: string;
  role: 'owner' | 'viewer';
  canApprove: boolean;
}

// ---------- the response envelope ----------

/**
 * The engine's versioned result formats (src/intel/*.mjs, TYPE and VERSION).
 * The app accepts only these versions; anything else is refused, never reshaped.
 */
export const ENGINE_CONTRACTS = {
  'ai-collector-audience-research': 1,
  'ai-collector-meta-audience-plan': 1,
  'ai-collector-competitor-analysis': 1,
  'ai-collector-lead-quality': 1,
  'ai-collector-campaign-recommendations': 1,
  'ai-collector-report': 1,
} as const;
export type EngineContractType = keyof typeof ENGINE_CONTRACTS;

/**
 * The three honest labels for any result:
 * - demo: invented demo data from this app (the mock client);
 * - engine-placeholder: produced by the engine's code, but its agents are
 *   placeholders and nothing was live;
 * - live: only when the bridge says live, the result itself says live, AND the
 *   engine reports an approved stage of 2 or more. Nothing today can reach it.
 */
export const RESULT_KINDS = ['demo', 'engine-placeholder', 'live'] as const;
export type ResultKind = (typeof RESULT_KINDS)[number];

/** Where a result came from and which engine format it follows. */
export interface ResultMeta {
  /** The engine format of the data, or null when the data has no engine format (app-built views). */
  type: EngineContractType | null;
  version: number | null;
  /** The engine's approved F4 stage as reported with the answer; null for demo data. */
  approvedStage: number | null;
  /** True only for a Live result. */
  live: boolean;
  /** True when the data is a saved engine sample (src/api/engine-samples). */
  engineSample: boolean;
}

/** Every response says what kind of result it is, so the UI can label it honestly. */
export interface ApiResult<T> {
  data: T;
  /** True for anything that is not Live. Kept for the existing screens. */
  simulated: boolean;
  source: 'mock' | 'engine';
  kind: ResultKind;
  meta: ResultMeta;
}
