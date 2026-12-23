// The app's connection to the local engine bridge (bridge/, Phase 3).
//
// The bridge runs on this computer only (npm run bridge, 127.0.0.1:8787) and
// answers only the app at http://localhost:8080. This client:
//   - sends the required X-AI-Collector-Client header and never sends cookies,
//     keys or tokens;
//   - gives up after a timeout, so a screen never waits forever;
//   - checks the shape of every answer and refuses anything unexpected, so no
//     screen ever shows invented or half-understood data;
//   - never treats an answer as live: the bridge always says live: false.
// It offers only what the bridge offers: status, agents, tasks, skills, validate.

import { ApiError } from '../client';
import type { EngineContractType, Permissions } from '../types';
import { assertContract } from '../labels';

export const BRIDGE_PROTOCOL = 1;
export const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:8787';
export const BRIDGE_TIMEOUT_MS = 5000;
export const CLIENT_HEADER = 'X-AI-Collector-Client';
export const VALIDATE_TYPES = ['research-input', 'research-output', 'audience-plan', 'competitor-input', 'lead-input'] as const;
export type ValidateType = (typeof VALIDATE_TYPES)[number];

/** Only a bridge on this computer is accepted. */
const LOCAL_URL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/;

export function bridgeUrl(configured: unknown = import.meta.env.VITE_ENGINE_URL): string {
  return typeof configured === 'string' && LOCAL_URL.test(configured) ? configured.replace(/\/$/, '') : DEFAULT_BRIDGE_URL;
}

// ---------- answer types (what the bridge really returns) ----------

/** Phase 3: every engine permission must be locked (false). An answer that says otherwise is refused. */
export type BridgePermissions = Permissions;

export interface BridgeStatus {
  bridgeProtocol: number;
  bridge: string;
  engineCommit: string | null;
  engineBranch: string | null;
  approvedStage: number | null;
  lockedStages: number[];
  pageReading: boolean;
  contracts: Record<string, number>;
  permissions: BridgePermissions;
  liveProviders: 0;
  live: false;
  agents: string;
  offers: string[];
  readAt: string;
  note: string;
}

export interface BridgeRole {
  source?: string;
  agent?: string | null;
  also?: string;
  skill?: string;
  runner?: boolean;
  needs?: string[];
  after?: string[];
  reads?: string[];
  outputType?: string | null;
  reviews?: string;
  job?: string;
}

export interface BridgeAgents { roles: Record<string, BridgeRole>; registryProblems: string[]; permissions: BridgePermissions }
export interface BridgeTasks { tasks: Record<string, { roles: string[]; order: string[] }> }
export interface BridgeSkills { foundationSkills: { id: string; title: string | null }[]; roleSkills: Record<string, string> }
export interface ValidationResult { type: ValidateType; engineFunction: string; ok: boolean; errors: string[]; errorCount: number; truncated: boolean }

/** Facts sent with every bridge answer (response headers). */
export interface BridgeAnswer<T> { data: T; engineCommit: string | null; approvedStage: number | null; live: false }

// ---------- shape checks ----------

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isStrList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const isPerms = (v: unknown): v is BridgePermissions => isObj(v) && ['web', 'spend', 'publish', 'external'].every((k) => v[k] === false);

function bad(what: string): never {
  throw new ApiError(`The bridge sent an unexpected ${what} answer. Nothing from it is shown.`, 'version-mismatch');
}

export function checkStatus(v: unknown): BridgeStatus {
  if (!isObj(v) || v.bridgeProtocol !== BRIDGE_PROTOCOL) bad('status (protocol)');
  if (v.live !== false || v.liveProviders !== 0) bad('status (live)');
  if (!(v.approvedStage === null || typeof v.approvedStage === 'number') || !Array.isArray(v.lockedStages) || !isPerms(v.permissions)) bad('status');
  if (!isStrList(v.offers) || !isObj(v.contracts) || typeof v.readAt !== 'string') bad('status');
  return v as unknown as BridgeStatus;
}

export function checkAgents(v: unknown): BridgeAgents {
  if (!isObj(v) || !isObj(v.roles) || !isStrList(v.registryProblems) || !isPerms(v.permissions)) bad('agents');
  for (const role of Object.values(v.roles)) if (!isObj(role)) bad('agents (role)');
  return v as unknown as BridgeAgents;
}

export function checkTasks(v: unknown): BridgeTasks {
  if (!isObj(v) || !isObj(v.tasks)) bad('tasks');
  for (const t of Object.values(v.tasks)) if (!isObj(t) || !isStrList(t.roles) || !isStrList(t.order)) bad('tasks (task)');
  return v as unknown as BridgeTasks;
}

export function checkSkills(v: unknown): BridgeSkills {
  if (!isObj(v) || !Array.isArray(v.foundationSkills) || !isObj(v.roleSkills)) bad('skills');
  for (const s of v.foundationSkills) if (!isObj(s) || typeof s.id !== 'string' || !(s.title === null || typeof s.title === 'string')) bad('skills (skill)');
  return v as unknown as BridgeSkills;
}

export function checkValidation(v: unknown, type: ValidateType): ValidationResult {
  if (!isObj(v) || v.type !== type || typeof v.ok !== 'boolean' || !isStrList(v.errors) || typeof v.errorCount !== 'number' || typeof v.truncated !== 'boolean') bad('validation');
  return v as unknown as ValidationResult;
}

// ---------- the owner's local project store (bridge/store-routes.mjs) ----------

export interface StoreStatus {
  available: boolean; file: string; reason?: string; schemaVersion?: number; integrity?: boolean;
  audit?: { ok: boolean; rows: number; brokenAt: number | null }; projects?: number; note?: string;
}
export interface StoreProject { id: string; name: string; createdAt: string; archived: boolean }
export interface StoreItem { id: string; kind: string; title: string; type: string | null; createdAt: string; result: unknown }
export interface StoreApproval { id: string; projectId: string | null; action: string; textHash: string; limits: Record<string, unknown>; decision: 'approve' | 'refuse'; decidedAt: string; usedAt: string | null }
export interface AuditRecord { seq: number; at: string; actor: string; action: string; projectId: string | null; detail: Record<string, unknown>; hash: string }
export interface StoreAudit { chain: { ok: boolean; rows: number; brokenAt: number | null }; records: AuditRecord[] }
export interface StoreBackup { file: string; bytes: number; createdAt: string; safetyCopy: boolean }
/** safetyCopy is null only when a closed store had no file to keep; whileClosed when restored while the store was closed. */
export interface StoreRestore { file: string; safetyCopy: string | null; folder: string; projects: number; whileClosed?: boolean }

const isProject = (p: unknown): p is StoreProject => isObj(p) && typeof p.id === 'string' && typeof p.name === 'string' && typeof p.createdAt === 'string';
export function checkStoreStatus(v: unknown): StoreStatus {
  if (!isObj(v) || typeof v.available !== 'boolean' || typeof v.file !== 'string') bad('store status');
  return v as unknown as StoreStatus;
}
export function checkProjects(v: unknown): StoreProject[] {
  if (!isObj(v) || !Array.isArray(v.projects) || !v.projects.every(isProject)) bad('projects');
  return v.projects as StoreProject[];
}
export function checkProject(v: unknown): StoreProject {
  if (!isObj(v) || !isProject(v.project)) bad('project');
  return v.project;
}
/** Saved items: each result must still be a known engine format (or the app's performance view). */
export function checkItems(v: unknown): StoreItem[] {
  if (!isObj(v) || !Array.isArray(v.items)) bad('items');
  for (const i of v.items) {
    if (!isObj(i) || typeof i.id !== 'string' || typeof i.title !== 'string' || !isObj(i.result)) bad('items (item)');
    const r = i.result as Record<string, unknown>;
    if (r.live === true) bad('items (live)');
    if (r.type !== 'ai-collector-app-performance-view') assertContract(r, r.type as EngineContractType);
  }
  return v.items as StoreItem[];
}
export function checkApprovals(v: unknown): StoreApproval[] {
  if (!isObj(v) || !Array.isArray(v.approvals)) bad('approvals');
  for (const a of v.approvals) if (!isObj(a) || typeof a.id !== 'string' || typeof a.action !== 'string' || (a.decision !== 'approve' && a.decision !== 'refuse')) bad('approvals (approval)');
  return v.approvals as StoreApproval[];
}
export function checkAudit(v: unknown): StoreAudit {
  if (!isObj(v) || !isObj(v.chain) || typeof v.chain.ok !== 'boolean' || !Array.isArray(v.records)) bad('audit');
  for (const r of v.records) if (!isObj(r) || typeof r.seq !== 'number' || typeof r.action !== 'string' || typeof r.hash !== 'string') bad('audit (record)');
  return v as unknown as StoreAudit;
}

export function checkBackups(v: unknown): StoreBackup[] {
  if (!isObj(v) || !Array.isArray(v.backups)) bad('backups');
  for (const b of v.backups) if (!isObj(b) || typeof b.file !== 'string' || typeof b.createdAt !== 'string' || typeof b.bytes !== 'number') bad('backups (backup)');
  return v.backups as StoreBackup[];
}
export function checkRestore(v: unknown): StoreRestore {
  if (!isObj(v) || !isObj(v.restored) || typeof v.restored.file !== 'string' || (typeof v.restored.safetyCopy !== 'string' && v.restored.safetyCopy !== null)) bad('restore');
  return v.restored as unknown as StoreRestore;
}

// ---------- the client ----------

// ---------- the AI Connector (MOCK ONLY: nothing is sent, nothing is spent) ----------

export interface ConnectorCaps { perCallUsd: number; perDayUsd: number }
export interface ConnectorStatus { provider: string; kind: string; model: string; simulated: boolean; caps: ConnectorCaps; spentTodayUsd: number | null; keyHeld: false; live: false }
export interface ConnectorPreview { provider: string; model: string; simulated: boolean; prompt: string; promptWasMasked: boolean; maxOutputTokens: number; maxCostUsd: number; caps: ConnectorCaps; hash: string }
export interface ConnectorRun { simulated: boolean; provider: string; model: string; text: string; outputWasMasked: boolean; usage: { inputTokens: number; outputTokens: number }; costUsd: number; realCostUsd: number; spentTodayUsd: number | null }
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
function connectorResult(v: unknown, fn: string): Record<string, unknown> {
  if (!isObj(v) || v.engineFunction !== fn || v.live !== false || !isObj(v.result)) bad(fn);
  return v.result as Record<string, unknown>;
}
export function checkConnectorStatus(v: unknown): ConnectorStatus {
  const r = connectorResult(v, 'connector.status');
  if (r.keyHeld !== false || r.live !== false || r.simulated !== true || !isObj(r.caps) || !num(r.caps.perCallUsd) || !num(r.caps.perDayUsd) || typeof r.provider !== 'string' || typeof r.model !== 'string') bad('connector status');
  if (r.spentTodayUsd !== null && !num(r.spentTodayUsd)) bad('connector status (spent)');
  return r as unknown as ConnectorStatus;
}
export function checkConnectorPreview(v: unknown): ConnectorPreview {
  const r = connectorResult(v, 'connector.preview');
  if (r.simulated !== true || typeof r.prompt !== 'string' || typeof r.hash !== 'string' || !/^[0-9a-f]{64}$/.test(r.hash) || !num(r.maxCostUsd) || !isObj(r.caps)) bad('connector preview');
  return r as unknown as ConnectorPreview;
}
export function checkConnectorRun(v: unknown): ConnectorRun {
  const r = connectorResult(v, 'connector.request');
  if (r.simulated !== true || r.realCostUsd !== 0 || typeof r.text !== 'string' || !isObj(r.usage)) bad('connector run');
  return r as unknown as ConnectorRun;
}

export interface BridgeClient {
  connectorStatus(): Promise<BridgeAnswer<ConnectorStatus>>;
  connectorPreview(prompt: string): Promise<BridgeAnswer<ConnectorPreview>>;
  /** Runs the stand-in provider for exactly the text whose hash was previewed. Single use. */
  connectorRun(prompt: string, approvedHash: string): Promise<BridgeAnswer<ConnectorRun>>;
  getStatus(): Promise<BridgeAnswer<BridgeStatus>>;
  getAgents(): Promise<BridgeAnswer<BridgeAgents>>;
  getTasks(): Promise<BridgeAnswer<BridgeTasks>>;
  getSkills(): Promise<BridgeAnswer<BridgeSkills>>;
  validate(type: ValidateType, item: unknown): Promise<BridgeAnswer<ValidationResult>>;
  /** The engine's offline analyzers and the orchestrator run. */
  analyze(route: AnalyzeRoute, body: unknown): Promise<BridgeAnswer<AnalyzeAnswer>>;
  /** The owner's local project store. Nothing is saved unless the owner asks. */
  storeStatus(): Promise<BridgeAnswer<StoreStatus>>;
  listProjects(): Promise<BridgeAnswer<StoreProject[]>>;
  createProject(name: string): Promise<BridgeAnswer<StoreProject>>;
  listItems(projectId: string): Promise<BridgeAnswer<StoreItem[]>>;
  saveItem(projectId: string, title: string, result: unknown): Promise<BridgeAnswer<{ id: string; title: string; type: string }>>;
  recordApproval(input: { projectId?: string | null; action: string; text: string; limits?: Record<string, unknown>; decision: 'approve' | 'refuse' }): Promise<BridgeAnswer<{ id: string; decision: string }>>;
  listApprovals(projectId?: string | null): Promise<BridgeAnswer<StoreApproval[]>>;
  getAudit(): Promise<BridgeAnswer<StoreAudit>>;
  backup(): Promise<BridgeAnswer<{ file: string; folder: string }>>;
  /** Archive hides a project (nothing is deleted); restore brings it back. One audit record each. */
  archiveProject(projectId: string): Promise<BridgeAnswer<StoreProject>>;
  restoreProject(projectId: string): Promise<BridgeAnswer<StoreProject>>;
  listBackups(): Promise<BridgeAnswer<StoreBackup[]>>;
  /** Replaces the store with one backup. The bridge saves the current store first as a safety copy. */
  restoreBackup(file: string): Promise<BridgeAnswer<StoreRestore>>;
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export function createBridgeClient(baseUrl: string = bridgeUrl(), fetchImpl: FetchLike = (i, o) => fetch(i, o), timeoutMs = BRIDGE_TIMEOUT_MS): BridgeClient {
  async function call<T>(path: string, check: (v: unknown) => T, body?: unknown): Promise<BridgeAnswer<T>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: body === undefined ? { [CLIENT_HEADER]: 'app' } : { [CLIENT_HEADER]: 'app', 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'omit',
        cache: 'no-store',
        signal: controller.signal,
      });
    } catch {
      throw controller.signal.aborted
        ? new ApiError(`The engine bridge did not answer within ${Math.round(timeoutMs / 1000)} seconds.`, 'unavailable')
        : new ApiError('The engine bridge is not running on this computer. Start it with: npm run bridge', 'not-connected');
    } finally {
      clearTimeout(timer);
    }
    let parsed: unknown = null;
    try { parsed = await response.json(); } catch { parsed = null; }
    if (!response.ok) {
      const message = isObj(parsed) && isObj(parsed.error) && typeof parsed.error.message === 'string' ? parsed.error.message : `status ${response.status}`;
      // The connector's own refusal (not previewed, used, expired, or a different text): the bridge is fine.
      if (response.status === 403 && isObj(parsed) && isObj(parsed.error) && parsed.error.code === 'not-approved') throw new ApiError(message, 'invalid-input');
      if (response.status === 429 && isObj(parsed) && isObj(parsed.error) && parsed.error.code === 'cap-reached') throw new ApiError(message, 'invalid-input');
      if (response.status === 403) throw new ApiError(`The bridge refused this app: ${message}`, 'not-connected');
      if (response.status === 404) throw new ApiError(`Not offered by the bridge: ${message}`, 'not-found');
      // The engine's own reasons (already shortened and masked by the bridge), at most 50 lines of text.
      const details = isObj(parsed) && isObj(parsed.error) && Array.isArray(parsed.error.details) ? parsed.error.details.filter((d): d is string => typeof d === 'string').slice(0, 50).map((d) => d.slice(0, 300)) : [];
      // The privacy guard (engine or store) refused personal data or a secret. The values were masked by the bridge.
      if (response.status === 400 && isObj(parsed) && isObj(parsed.error) && parsed.error.reason === 'privacy') throw new ApiError(`Refused by the privacy guard: ${message}`, 'privacy', details);
      if (response.status === 400 || response.status === 413 || response.status === 415) throw new ApiError(`The bridge refused the input: ${message}`, 'invalid-input', details);
      if (response.status === 423) throw new ApiError(`Locked: ${message}`, 'locked');
      if (response.status === 503) throw new ApiError(message, 'unavailable', details);
      throw new ApiError(`The bridge answered: ${message}`, 'unavailable');
    }
    // The bridge must never say live. If it ever does, refuse the answer.
    if (response.headers.get('x-ai-collector-live') !== 'false') bad('(live header)');
    const stage = response.headers.get('x-ai-collector-stage');
    return {
      data: check(parsed),
      engineCommit: response.headers.get('x-ai-collector-engine'),
      approvedStage: stage !== null && /^\d+$/.test(stage) ? Number(stage) : null,
      live: false,
    };
  }

  return {
    getStatus: () => call('/status', checkStatus),
    getAgents: () => call('/agents', checkAgents),
    getTasks: () => call('/tasks', checkTasks),
    getSkills: () => call('/skills', checkSkills),
    validate: (type, item) => {
      if (!(VALIDATE_TYPES as readonly string[]).includes(type)) return Promise.reject(new ApiError('Not offered by the bridge yet.', 'not-found'));
      return call(`/validate/${type}`, (v) => checkValidation(v, type), item);
    },
    analyze: (route, body) => {
      if (!Object.hasOwn(ANALYZE_ROUTES, route)) return Promise.reject(new ApiError('Not offered by the bridge yet.', 'not-offered'));
      return call(route, (v) => checkAnalyze(route, v), body);
    },
    connectorStatus: () => call('/connector/status', checkConnectorStatus),
    connectorPreview: (prompt) => call('/connector/preview', checkConnectorPreview, { prompt }),
    connectorRun: (prompt, approvedHash) => call('/connector/run', checkConnectorRun, { prompt, approvedHash }),
    storeStatus: () => call('/store/status', checkStoreStatus),
    listProjects: () => call('/projects', checkProjects),
    createProject: (name) => call('/projects/create', checkProject, { name }),
    listItems: (projectId) => call('/projects/items', checkItems, { projectId }),
    saveItem: (projectId, title, result) => call('/projects/items/save', (v) => {
      if (!isObj(v) || !isObj(v.item) || typeof v.item.id !== 'string') bad('saved item');
      return v.item as { id: string; title: string; type: string };
    }, { projectId, title, result }),
    recordApproval: (input) => call('/approvals/record', (v) => {
      if (!isObj(v) || !isObj(v.approval) || typeof v.approval.id !== 'string') bad('approval');
      return v.approval as { id: string; decision: string };
    }, { ...input, projectId: input.projectId ?? null }),
    listApprovals: (projectId = null) => call('/approvals/list', checkApprovals, { projectId }),
    getAudit: () => call('/audit', checkAudit),
    backup: () => call('/store/backup', (v) => {
      if (!isObj(v) || !isObj(v.backup) || typeof v.backup.file !== 'string') bad('backup');
      return v.backup as { file: string; folder: string };
    }, {}),
    archiveProject: (projectId) => call('/projects/archive', checkProject, { projectId }),
    restoreProject: (projectId) => call('/projects/restore', checkProject, { projectId }),
    listBackups: () => call('/store/backups', checkBackups),
    restoreBackup: (file) => call('/store/restore', checkRestore, { file }),
  };
}

export const bridge: BridgeClient = createBridgeClient();

// ---------- Step 3D PROTOTYPE: engine analyzers ----------


/** Each analyzer route, the engine format it must return (null: an app view of engine functions). */
export const ANALYZE_ROUTES = {
  '/analyze/competitors': 'ai-collector-competitor-analysis',
  '/analyze/leads': 'ai-collector-lead-quality',
  '/plan/audience': 'ai-collector-meta-audience-plan',
  '/recommend': 'ai-collector-campaign-recommendations',
  '/report': 'ai-collector-report',
  '/analyze/performance': null,
  '/orchestrator/simulate': null,
  '/research': null, // always 423 locked below Stage 2 (or 400 with the engine's reasons)
} as const satisfies Record<string, EngineContractType | null>;
export type AnalyzeRoute = keyof typeof ANALYZE_ROUTES;

export interface AnalyzeAnswer { engineFunction: string; live: false; result: unknown }

export function checkAnalyze(route: AnalyzeRoute, v: unknown): AnalyzeAnswer {
  if (!isObj(v) || typeof v.engineFunction !== 'string' || v.live !== false || !isObj(v.result)) bad(`${route}`);
  const expected = ANALYZE_ROUTES[route];
  if (expected) assertContract(v.result, expected); // refuses another format or version
  else if (route === '/analyze/performance' && (v.result as Record<string, unknown>).type !== 'ai-collector-app-performance-view') bad(route);
  if ((v.result as Record<string, unknown>).live === true) bad(`${route} (live)`);
  return v as unknown as AnalyzeAnswer;
}
