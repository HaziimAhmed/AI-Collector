// ONE Skills Library for every agent and department.
//
// Sources, each named honestly:
//   engine-foundation  the engine's approved method files (docs/foundation/skills/)
//   engine-module      the engine's code modules (src/intel, src/orchestration)
//   app-internal       skills written in this app (src/core), with unit tests here
//   claude-code-local  skills installed in Claude Code on this computer: they help
//                      Claude while building, the app itself cannot run them
//   third-party        public candidates found on GitHub. Only READ, never
//                      downloaded, installed or run. None goes past "Under Review"
//                      without the owner's explicit approval of that skill and version.

import type { Level } from './permissions';

export const SKILL_STATUSES = ['Discovered', 'Under Review', 'Approved', 'Installed', 'Tested', 'Available', 'Rejected'] as const;
export type SkillStatus = (typeof SKILL_STATUSES)[number];
export type SkillSource = 'engine-foundation' | 'engine-module' | 'app-internal' | 'claude-code-local' | 'third-party';

export interface LibrarySkill {
  id: string;
  name: string;
  description: string;
  departments: string[];
  category: string;
  source: SkillSource;
  /** Official repository or file path where the skill lives. */
  location: string;
  license: string;
  version: string;
  maintenance: string;
  dependencies: string[];
  compatibility: string;
  permissions: Level[];
  securityReview: 'owner-approved' | 'internal-tests-pass' | 'not-reviewed' | 'read-only-evaluation' | 'rejected';
  status: SkillStatus;
  tests: string;
  /** Where it can actually run today. */
  runsIn: 'app' | 'engine' | 'claude-code' | 'nowhere-yet';
  checkedOn: string;
  evidence: string;
  /** Internal skills start disabled until the owner enables them. */
  needsOwnerEnable: boolean;
  rejectedReason?: string;
}

const CHECKED = '2026-12-11';
const ENGINE = 'engine repository AI-Collector (branch marketing-intelligence)'; // no folder path: this text ships in the built app

const foundation = (id: string, name: string, description: string, departments: string[]): LibrarySkill => ({
  id, name, description, departments, category: 'method', source: 'engine-foundation', location: `${ENGINE} docs/foundation/skills/${id}.md`,
  license: 'Project-owned (AI-Collector)', version: 'foundation v1', maintenance: 'Changed only with owner approval', dependencies: [],
  compatibility: 'Engine agents (docs/foundation/agents)', permissions: ['read'], securityReview: 'owner-approved', status: 'Approved',
  tests: 'Method text, no code to test', runsIn: 'engine', checkedOn: CHECKED, evidence: 'File present in the engine repo (read-only check).', needsOwnerEnable: false,
});

const engineModule = (id: string, name: string, description: string, path: string, departments: string[]): LibrarySkill => ({
  id, name, description, departments, category: 'engine code', source: 'engine-module', location: `${ENGINE} ${path}`,
  license: 'Project-owned (AI-Collector)', version: 'df4e836', maintenance: 'Engine branch marketing-intelligence', dependencies: ['Node.js'],
  compatibility: 'Engine orchestrator; this app mirrors its output types', permissions: ['read'], securityReview: 'owner-approved', status: 'Installed',
  tests: 'Engine has its own test suite (not run by this app). The app checks role and task parity with the engine registry.', runsIn: 'engine',
  checkedOn: CHECKED, evidence: 'Module present in the engine repo; parity test in src/test/engine-parity.test.ts.', needsOwnerEnable: false,
});

const internal = (id: string, name: string, description: string, file: string, departments: string[], permissions: Level[], tests: string): LibrarySkill => ({
  id, name, description, departments, category: 'app skill', source: 'app-internal', location: `apps/web/${file}`,
  license: 'Project-owned (AI-Collector)', version: '1.0.0', maintenance: 'Maintained in this repository', dependencies: [],
  compatibility: 'Runs in the browser, offline, no network', permissions, securityReview: 'internal-tests-pass', status: 'Tested',
  tests, runsIn: 'app', checkedOn: CHECKED, evidence: 'Unit tests in src/test/core.test.ts pass (npm test).', needsOwnerEnable: true,
});

const local = (id: string, name: string, description: string, departments: string[]): LibrarySkill => ({
  id, name, description, departments, category: 'Claude Code skill', source: 'claude-code-local', location: 'Claude Code on this computer (skill list of the build session)',
  license: 'See the skill package in Claude Code', version: 'as installed', maintenance: 'Updated with Claude Code', dependencies: ['Claude Code'],
  compatibility: 'Claude Code only. This web app cannot call it.', permissions: ['read', 'edit'], securityReview: 'not-reviewed', status: 'Installed',
  tests: 'Not tested by this app', runsIn: 'claude-code', checkedOn: CHECKED, evidence: 'Listed as available in the Claude Code session that built this app.', needsOwnerEnable: false,
});

const candidate = (s: Partial<LibrarySkill> & Pick<LibrarySkill, 'id' | 'name' | 'description' | 'location' | 'license' | 'maintenance' | 'evidence'>): LibrarySkill => ({
  departments: [], category: 'third-party candidate', source: 'third-party', version: 'unknown', dependencies: ['unknown'],
  compatibility: 'unknown until reviewed', permissions: [], securityReview: 'read-only-evaluation', status: 'Discovered',
  tests: 'None run. Nothing was downloaded or executed.', runsIn: 'nowhere-yet', checkedOn: CHECKED, needsOwnerEnable: true, ...s,
});

export const SKILL_LIBRARY: LibrarySkill[] = [
  // --- engine foundation methods (approved by the owner) ---
  foundation('evidence-and-sources', 'Evidence and sources', 'Labels every claim (Verified Fact, Platform-Verified Option, Research-Based Inference, Unverified Assumption) and cites sources.', ['marketing', 'research', 'all']),
  foundation('market-and-competitor-research', 'Market and competitor research', 'How to describe a market and compare public competitors without inventing data.', ['marketing', 'research']),
  foundation('meta-audience-design', 'Meta audience design', 'Turns segments into testable ad-set proposals that stay unverified until checked in Ads Manager.', ['marketing']),
  foundation('strategy-and-testing', 'Strategy and testing', 'Chooses what to test first and how success is measured.', ['marketing', 'business']),
  foundation('segmentation-and-intent', 'Segmentation and intent', 'Groups an audience by need and buying intent.', ['marketing']),
  foundation('challenge-methods', 'Challenge methods', 'Ways to try to prove a plan wrong before money is spent.', ['marketing', 'business', 'all']),
  foundation('advertising-copy', 'Advertising copy', 'Writes copy for each motive and objection, within platform rules.', ['marketing', 'creative']),
  foundation('customer-research-and-personas', 'Customer research and personas', 'Builds personas from real evidence, marking assumptions.', ['marketing', 'research']),

  // --- engine code modules ---
  engineModule('engine-research', 'Audience research module', 'Produces the sourced research document (ai-collector-audience-research v1).', 'src/intel/research.mjs', ['marketing', 'research']),
  engineModule('engine-meta-tests', 'Meta test planner', 'Ad-set proposals with stop rules; every proposal needs owner approval.', 'src/intel/meta-tests.mjs', ['marketing']),
  engineModule('engine-competitors', 'Competitor comparison', 'Compares competitors on positioning, offers and angles.', 'src/intel/competitors.mjs', ['marketing', 'research']),
  engineModule('engine-leads', 'Lead quality scoring', 'Wilson 95% interval lead quality with a minimum sample of 30.', 'src/intel/leads.mjs', ['marketing', 'finance']),
  engineModule('engine-recommend', 'Campaign recommendations', 'Stop/fix/keep advice from rules of thumb; advice only.', 'src/intel/recommend.mjs', ['marketing']),
  engineModule('engine-report', 'Report builder', 'The 12-section report.', 'src/intel/report.mjs', ['marketing', 'research', 'all']),
  engineModule('engine-gateway', 'Research provider gateway (design)', 'Provider-independent gateway, mock-only tests (docs/intel-provider-design.md).', 'src/intel/gateway.mjs', ['technology', 'research']),
  engineModule('engine-privacy', 'Privacy review', 'Scans agent outputs for personal and sensitive data before anything leaves.', 'src/orchestration/security.mjs', ['all']),

  // --- written in this app ---
  internal('copy-compliance', 'Copy compliance check', 'Checks ad copy for unsupported numbers, guarantees and superlatives, sensitive traits (English AND Arabic), personal data, unverified Meta claims and Meta length limits. Fills the engine gap where sensitive-trait checks were English-only.', 'src/core/copy.ts', ['marketing', 'creative'], ['read'], 'English and Arabic sensitive-trait cases, numbers, length limits'),
  internal('csv-analysis', 'Local data analysis', 'Reads a CSV file in the browser and summarises columns. The file never leaves the device.', 'src/core/csv.ts', ['research', 'business', 'finance', 'marketing'], ['read'], 'Numbers, blanks and quoted commas'),

  // --- Claude Code skills on this computer (help while building; the app cannot run them) ---
  local('cc-docx', 'Word documents (docx)', 'Create and edit .docx files.', ['business', 'creative']),
  local('cc-xlsx', 'Spreadsheets (xlsx)', 'Create and edit spreadsheets.', ['business', 'finance', 'research']),
  local('cc-pdf', 'PDF tools', 'Read, merge and create PDFs.', ['research', 'business']),
  local('cc-pptx', 'Presentations (pptx)', 'Create and edit slide decks.', ['creative', 'business']),
  local('cc-skill-creator', 'Skill creator', 'Writes and tests new Claude skills.', ['technology']),
  local('cc-deep-research', 'Deep research', 'Multi-source research reports with citations.', ['research']),
  local('cc-dataviz', 'Data visualisation', 'Chart method with a colour validator (used to build this app\'s charts).', ['research', 'marketing']),
  local('cc-marketing', 'Marketing plugin skills', 'Campaign plan, SEO audit, competitive brief, performance report, email sequence, brand review.', ['marketing']),

  // --- third-party candidates (read-only evaluation, nothing installed) ---
  // 2026-12-12: entries for removed departments (technology, cybersecurity), a deprecated repository,
  // a duplicate of installed skills and an off-purpose repository were removed. Rejections that guard
  // a decision (free-model claims, router, second orchestrator, link lists) are kept.
  candidate({
    id: 'gh-dsh-free-model', name: 'Ebony-Vinyl/dsh-our-free-model', description: 'Claims unlimited free frontier models with no login or API key.', location: 'https://github.com/topics/ai-agents',
    license: 'unknown', maintenance: 'unknown', status: 'Rejected', securityReview: 'rejected', rejectedReason: 'Suspicious claims (free unlimited frontier models without keys); possible credential or traffic harvesting.',
    evidence: 'Description on the ai-agents topic page.',
  }),
  candidate({
    id: 'gh-omniroute', name: 'cheaper-inference/OmniRoute', description: 'Model router claiming billions of free tokens a month.', location: 'https://github.com/topics/ai-agents',
    license: 'unknown', maintenance: 'unknown', status: 'Rejected', securityReview: 'rejected', rejectedReason: 'Unverified marketing claims; would route prompts through an unknown third party. The app has its own router.',
    evidence: 'Description on the topic page.',
  }),
  candidate({
    id: 'gh-autogpt', name: 'Significant-Gravitas/AutoGPT', description: 'General agent platform.', location: 'https://github.com/topics/ai-agents', license: 'unknown (not read)', maintenance: 'unknown',
    status: 'Rejected', securityReview: 'rejected', rejectedReason: 'A second orchestration system; the owner asked for one central orchestrator.', evidence: 'Topic page listing.',
  }),
  candidate({
    id: 'gh-awesome-lists', name: 'Awesome lists (ComposioHQ/awesome-claude-skills, hesreallyhim/awesome-claude-code)', description: 'Curated link lists.',
    location: 'https://github.com/topics/agent-skills', license: 'unknown', maintenance: 'unknown', status: 'Rejected', securityReview: 'rejected',
    rejectedReason: 'Aggregation lists, not skills. Useful only as pointers; each linked repository would need its own review.', evidence: 'Topic page listing.',
  }),
];

export function skillById(id: string) { return SKILL_LIBRARY.find((s) => s.id === id); }

/** True only when the skill can really run today in the app and is switched on. */
export function isOperational(skill: LibrarySkill, enabled: Record<string, boolean>): boolean {
  if (skill.runsIn !== 'app') return false;
  if (skill.status !== 'Tested' && skill.status !== 'Available') return false;
  return skill.needsOwnerEnable ? enabled[skill.id] === true : true;
}

export function validateLibrary(list = SKILL_LIBRARY): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const s of list) {
    if (seen.has(s.id)) problems.push(`duplicate skill id ${s.id}`);
    seen.add(s.id);
    if (!s.name || !s.description || !s.location || !s.license || !s.checkedOn) problems.push(`${s.id}: missing required field`);
    if (s.source === 'third-party' && !['Discovered', 'Under Review', 'Rejected'].includes(s.status)) problems.push(`${s.id}: third-party skills cannot pass Under Review without the owner`);
    if (s.status === 'Rejected' && !s.rejectedReason) problems.push(`${s.id}: rejected without a reason`);
  }
  return problems;
}
