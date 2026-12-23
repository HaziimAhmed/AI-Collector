// The ONLY file of the bridge that loads engine code. It loads a fixed list of
// engine modules, read-only, and never writes to the engine folder.
//
// Allowed:
//   engine/policy.mjs                    the approved stage (read only, never changed)
//   src/orchestration/registry.mjs       LOCKED permissions, ROLES, TASKS, checkRegistry
//   src/orchestration/orchestrator.mjs   plan(task); run() only from bridge/analyze.mjs with the offline runner
//   src/modules/ads/{report,metrics,rules}.js  the Ads Manager report reader, metrics and keep/fix/stop rules (Step 3D)
//   src/connector/{connector,mock-provider}.mjs  the AI Connector with its stand-in provider only (mock; no live adapter, no key)
//   src/intel/{research,meta-tests,competitors,leads,recommend,report}.mjs  TYPE, VERSION and the input/output checkers
// Read as files (never imported): the first heading line of docs/foundation/skills/*.md.
// Never loaded: src/intel/gateway.mjs (outside research services),
// engine/adapters/*, engine/f4/*, engine/isolation.mjs, engine/run.mjs.
// bridge-isolation.test.ts checks the whole import graph of this list.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** The repository root: this file is apps/web/bridge/engine-access.mjs. */
export const ENGINE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

export const ALLOWED_ENGINE_MODULES = Object.freeze([
  'engine/policy.mjs',
  'src/orchestration/registry.mjs',
  'src/orchestration/orchestrator.mjs',
  'src/intel/research.mjs',
  'src/intel/meta-tests.mjs',
  'src/intel/competitors.mjs',
  'src/intel/leads.mjs',
  'src/intel/recommend.mjs',
  'src/intel/report.mjs',
  'src/modules/ads/report.js',
  'src/modules/ads/metrics.js',
  'src/modules/ads/rules.js', 'src/store/store.mjs',
  'src/connector/connector.mjs', 'src/connector/mock-provider.mjs',
]);

/** Files that must never be reached, directly or through another module. */
export const FORBIDDEN_ENGINE_FILES = Object.freeze([
  /^src\/intel\/gateway\.mjs$/,
  /^engine\/adapters\//,
  /^engine\/f4\//,
  /^engine\/isolation\.mjs$/,
  /^engine\/run\.mjs$/,
]);

const INTEL = ['research', 'meta-tests', 'competitors', 'leads', 'recommend', 'report'];

export class EngineMissingError extends Error {}

async function load(rel) {
  if (!ALLOWED_ENGINE_MODULES.includes(rel)) throw new Error(`Engine module not on the allowlist: ${rel}`);
  return import(pathToFileURL(resolve(ENGINE_ROOT, rel)).href);
}

/**
 * The engine commit, read from the engine's .git files (HEAD, then the branch
 * ref or packed-refs). Plain file reads: no git program, no child process.
 */
export function readEngineCommit(root = ENGINE_ROOT) {
  let gitDir = resolve(root, '.git');
  if (!existsSync(gitDir)) return { commit: null, branch: null, problem: 'no .git folder' };
  if (statSync(gitDir).isFile()) {
    const pointer = readFileSync(gitDir, 'utf8').match(/^gitdir:\s*(.+)\s*$/m);
    if (!pointer) return { commit: null, branch: null, problem: '.git file without gitdir' };
    gitDir = resolve(root, pointer[1].trim());
  }
  const head = readFileSync(resolve(gitDir, 'HEAD'), 'utf8').trim();
  if (/^[0-9a-f]{40}$/.test(head)) return { commit: head, branch: null, problem: null };
  const ref = head.match(/^ref:\s*(refs\/[\w./-]+)$/);
  if (!ref || ref[1].includes('..')) return { commit: null, branch: null, problem: 'HEAD is not readable' };
  const branch = ref[1].replace(/^refs\/heads\//, '');
  // A linked worktree keeps HEAD in its own folder and the branches in the shared one.
  const common = resolve(gitDir, 'commondir');
  if (existsSync(common)) gitDir = resolve(gitDir, readFileSync(common, 'utf8').trim());
  const loose = resolve(gitDir, ref[1]);
  if (existsSync(loose)) {
    const sha = readFileSync(loose, 'utf8').trim();
    if (/^[0-9a-f]{40}$/.test(sha)) return { commit: sha, branch, problem: null };
  }
  const packed = resolve(gitDir, 'packed-refs');
  if (existsSync(packed)) {
    for (const line of readFileSync(packed, 'utf8').split(/\r?\n/)) {
      const [sha, name] = line.split(' ');
      if (name === ref[1] && /^[0-9a-f]{40}$/.test(sha)) return { commit: sha, branch, problem: null };
    }
  }
  return { commit: null, branch, problem: 'branch ref not found' };
}

/**
 * Reads what GET /status reports. Called once when the bridge starts: a change
 * to the engine (stage, formats, commit) is seen only after a bridge restart.
 */
/** The role fields the bridge passes on. A field the engine adds later is dropped until approved. */
export const ROLE_FIELDS = Object.freeze(['source', 'agent', 'also', 'skill', 'runner', 'needs', 'after', 'reads', 'outputType', 'reviews', 'job']);

const plain = (value) => JSON.parse(JSON.stringify(value));

/** The engine's foundation skills: file name and first heading line only. */
function readFoundationSkills() {
  const dir = resolve(ENGINE_ROOT, 'docs/foundation/skills');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^[a-z0-9-]+\.md$/.test(f)).sort().map((f) => {
    const first = readFileSync(resolve(dir, f), 'utf8').split(/\r?\n/, 1)[0];
    const heading = first.match(/^#\s+(.+)$/);
    return { id: f.slice(0, -3), title: heading ? heading[1].trim().slice(0, 120) : null };
  });
}

export async function readEngineFacts() {
  if (!existsSync(resolve(ENGINE_ROOT, 'src/intel/contract.mjs'))) throw new EngineMissingError(`Engine repository missing at ${ENGINE_ROOT}`);
  const { POLICY } = await load('engine/policy.mjs');
  const { LOCKED, ROLES, TASKS, checkRegistry } = await load('src/orchestration/registry.mjs');
  const { plan } = await load('src/orchestration/orchestrator.mjs');
  const research = await load('src/intel/research.mjs');
  const metaTests = await load('src/intel/meta-tests.mjs');
  const competitors = await load('src/intel/competitors.mjs');
  const leads = await load('src/intel/leads.mjs');
  const contracts = {};
  for (const name of INTEL) {
    const m = await load(`src/intel/${name}.mjs`);
    contracts[m.TYPE] = m.VERSION;
  }
  const approvedStage = Number.isInteger(POLICY.approvedStage) ? POLICY.approvedStage : null;
  return Object.freeze({
    approvedStage,
    pageReading: POLICY.pageReading === true,
    permissions: { web: LOCKED.web === true, spend: LOCKED.spend === true, publish: LOCKED.publish === true, external: LOCKED.external === true },
    contracts: Object.freeze(contracts),
    git: readEngineCommit(),
    roles: Object.freeze(Object.fromEntries(Object.entries(ROLES).map(([id, role]) => [id, plain(Object.fromEntries(ROLE_FIELDS.filter((k) => k in role).map((k) => [k, role[k]])))]))),
    registryProblems: Object.freeze(plain(checkRegistry())),
    tasks: Object.freeze(Object.fromEntries(Object.entries(TASKS).map(([name, roles]) => [name, { roles: [...roles], order: plan(name) }]))),
    foundationSkills: Object.freeze(readFoundationSkills()),
    roleSkills: Object.freeze(Object.fromEntries(Object.entries(ROLES).filter(([, r]) => typeof r.skill === 'string').map(([id, r]) => [id, r.skill]))),
    // The five engine checkers. Each returns the engine's Check (ok, errors).
    validators: Object.freeze({
      'research-input': { engineFunction: 'validateResearchInput', check: (item) => research.validateResearchInput(item) },
      'research-output': { engineFunction: 'validateResearchOutput', check: (item) => research.validateResearchOutput(item, { now: new Date() }) },
      'audience-plan': { engineFunction: 'validateAudiencePlan', check: (item) => metaTests.validateAudiencePlan(item) },
      'competitor-input': { engineFunction: 'validateCompetitorInput', check: (item) => competitors.validateCompetitorInput(item, { now: new Date() }) },
      'lead-input': { engineFunction: 'validateLeadInput', check: (item) => leads.validateLeadInput(item, { now: new Date() }) },
    }),
  });
}

/** Step 3D (prototype): the engine's offline analyzers. Each is pure and deterministic. */
export async function loadAnalyzers() {
  const [research, metaTests, competitors, leads, recommend, report, orchestrator, registry, adsReport, adsMetrics, adsRules] = await Promise.all([
    'src/intel/research.mjs', 'src/intel/meta-tests.mjs', 'src/intel/competitors.mjs', 'src/intel/leads.mjs', 'src/intel/recommend.mjs',
    'src/intel/report.mjs', 'src/orchestration/orchestrator.mjs', 'src/orchestration/registry.mjs',
    'src/modules/ads/report.js', 'src/modules/ads/metrics.js', 'src/modules/ads/rules.js',
  ].map(load));
  return Object.freeze({ research, metaTests, competitors, leads, recommend, report, orchestrator, registry, adsReport, adsMetrics, adsRules });
}

/**
 * Step 3D (prototype): the app's fixed invented inputs (owner decision Q6), for
 * /orchestrator/simulate only. Loaded on demand, so the bridge starts without them.
 */
export const loadDemoInputs = () => import(pathToFileURL(resolve(dirname(fileURLToPath(import.meta.url)), '../src/api/mock/demo-inputs.ts')).href);

/** The engine's AI Connector and its stand-in provider (MOCK ONLY; the live gate stays shut at Stage 1). */
export async function loadConnector() {
  const [connector, mock] = await Promise.all(['src/connector/connector.mjs', 'src/connector/mock-provider.mjs'].map(load));
  return Object.freeze({ createConnector: connector.createConnector, createMockProvider: mock.createMockProvider });
}

/** The engine's local store module (node:sqlite). Opened by store-routes.mjs only. */
export const loadStore = () => load('src/store/store.mjs');
