// A typed copy of the engine's role registry (src/orchestration/registry.mjs at
// commit df4e836) and the mapping of the twelve app agents onto those roles.
// The engine stays the source of truth: when the HTTP client is connected,
// listAgents() reads the real registry and this copy is only a fallback.

import type { Agent, AgentId, Role, RoleId, Skill, TaskName } from './types';
import { LOCKED_PERMISSIONS } from './types';

const role = (r: Omit<Role, 'permissions'>): Role => ({ ...r, permissions: { ...LOCKED_PERMISSIONS } });

export const ROLES: Record<RoleId, Role> = {
  'chief-orchestrator': role({
    id: 'chief-orchestrator', source: 'project-new', agent: null, runner: false, needs: [], reads: [], outputType: null,
    job: 'Chooses the team for a task, passes each agent only what it needs, collects results, and reports. It writes no content.',
  }),
  intake: role({
    id: 'intake', source: 'foundation', agent: 'intake-analyst', runner: true, needs: [], reads: ['brief'],
    outputType: 'ai-collector-intake', job: 'Restates the brief and lists gaps. Sees the brief only.',
  }),
  'market-research': role({
    id: 'market-research', source: 'foundation', agent: 'market-researcher', skill: 'market-and-competitor-research', runner: true,
    needs: ['intake'], reads: ['brief'], outputType: 'ai-collector-audience-research',
    job: 'Describes the market and produces the sourced research document through src/intel/research.mjs.',
  }),
  'competitor-analysis': role({
    id: 'competitor-analysis', source: 'foundation', agent: 'market-researcher', skill: 'market-and-competitor-research', runner: true,
    needs: ['intake'], reads: ['brief'], outputType: 'ai-collector-competitor-analysis',
    job: 'Compares public competitors on positioning, offers, messages and angles (src/intel/competitors.mjs).',
  }),
  'meta-audience': role({
    id: 'meta-audience', source: 'foundation', agent: 'meta-targeting-specialist', runner: true,
    needs: ['market-research'], reads: [], outputType: 'ai-collector-meta-audience-plan',
    job: 'Turns segments into testable ad-set proposals. Options stay unverified until checked in Ads Manager.',
  }),
  'lead-intelligence': role({
    id: 'lead-intelligence', source: 'global', agent: 'sales-pipeline-analyst', runner: true, needs: [], reads: ['leads'],
    outputType: 'ai-collector-lead-quality', job: 'Scores lead quality from outcomes the owner supplies (src/intel/leads.mjs).',
  }),
  'campaign-strategy': role({
    id: 'campaign-strategy', source: 'foundation', agent: 'strategist', also: 'campaign-planner', runner: true,
    needs: ['market-research', 'meta-audience', 'competitor-analysis'], reads: [],
    outputType: 'ai-collector-campaign-recommendations',
    job: 'Decides what to test first, what to leave out, and how success is measured.',
  }),
  challenge: role({
    id: 'challenge', source: 'foundation', agent: 'challenger', runner: true, needs: ['campaign-strategy'], reads: [],
    outputType: 'ai-collector-challenge', reviews: 'campaign-strategy',
    job: "Tries to show the plan is wrong. Sees results only, never other agents' instructions.",
  }),
  copywriter: role({
    id: 'copywriter', source: 'foundation', agent: 'copywriter', runner: true, needs: ['campaign-strategy'], reads: [],
    outputType: 'ai-collector-copy-draft', job: "Writes ad copy for each audience's motive and objection.",
  }),
  qa: role({
    id: 'qa', source: 'global', agent: 'ops-quality-assurance-director', also: 'verifier', runner: true,
    needs: ['copywriter', 'campaign-strategy', 'market-research'], reads: [],
    outputType: 'ai-collector-qa-review', reviews: 'copywriter',
    job: 'Checks facts, numbers, sources and compliance of the copy. Read-only: reports, never rewrites.',
  }),
  'data-analyst': role({
    id: 'data-analyst', source: 'global', agent: 'research-market-data-analyst', runner: true, needs: [],
    after: ['lead-intelligence'], reads: [], outputType: 'ai-collector-data-analysis',
    job: 'Runs the numbers and says what the data does and does not support.',
  }),
  reporting: role({
    id: 'reporting', source: 'global', agent: 'ops-performance-analyst', runner: true, needs: [],
    after: ['market-research', 'competitor-analysis', 'meta-audience', 'campaign-strategy', 'challenge',
      'copywriter', 'qa', 'lead-intelligence', 'data-analyst'],
    reads: [], outputType: 'ai-collector-report',
    job: 'Assembles the report (src/intel/report.mjs) and shows every block, gap and owner decision.',
  }),
  'security-privacy': role({
    id: 'security-privacy', source: 'project-new', agent: null, runner: false, needs: [], reads: [], outputType: 'ai-collector-privacy-review',
    job: 'Scans every output for personal data and secrets (src/orchestration/security.mjs). Always runs last.',
  }),
  'code-review': role({
    id: 'code-review', source: 'built-in', agent: 'code-review skill (Claude Code)', runner: false, needs: [], reads: [],
    outputType: null, job: 'Development use only. Not part of the runtime team.',
  }),
};

export const TASKS: Record<TaskName, RoleId[]> = {
  'audience-plan': ['intake', 'market-research', 'competitor-analysis', 'meta-audience', 'campaign-strategy',
    'challenge', 'copywriter', 'qa', 'reporting'],
  'lead-review': ['lead-intelligence', 'data-analyst', 'reporting'],
  'performance-report': ['data-analyst', 'reporting'],
};

/** Same ordering rule as orchestrator.plan(): hard needs first, optional "after" only if present. */
export function planTask(task: TaskName): RoleId[] {
  const list = TASKS[task];
  const chosen = new Set(list);
  const deps = (id: RoleId) => [...ROLES[id].needs, ...(ROLES[id].after ?? []).filter((d) => chosen.has(d))];
  const order: RoleId[] = [];
  const left = new Set(list);
  while (left.size) {
    const next = list.find((id) => left.has(id) && deps(id).every((d) => !left.has(d)));
    if (!next) throw new Error('The task has a loop between roles.');
    order.push(next);
    left.delete(next);
  }
  return order;
}

// Skills each foundation agent uses (front matter of docs/foundation/agents/*.md).
const AGENT_SKILLS: Record<string, string[]> = {
  'intake-analyst': ['evidence-and-sources'],
  'market-researcher': ['market-and-competitor-research', 'evidence-and-sources'],
  'meta-targeting-specialist': ['meta-audience-design', 'evidence-and-sources'],
  strategist: ['strategy-and-testing', 'segmentation-and-intent'],
  'campaign-planner': ['strategy-and-testing', 'meta-audience-design'],
  challenger: ['challenge-methods', 'evidence-and-sources'],
  copywriter: ['advertising-copy'],
  verifier: ['evidence-and-sources'],
};

interface AgentDef { id: AgentId; roleId: RoleId; mapping: Agent['mapping']; underlying: string | null }

/** The twelve agents of the app and the registry role each one really is. */
export const AGENT_DEFS: AgentDef[] = [
  { id: 'chief-orchestrator', roleId: 'chief-orchestrator', mapping: 'code', underlying: null },
  { id: 'market-research', roleId: 'market-research', mapping: 'primary', underlying: 'market-researcher' },
  { id: 'meta-audience', roleId: 'meta-audience', mapping: 'primary', underlying: 'meta-targeting-specialist' },
  { id: 'competitor-analysis', roleId: 'competitor-analysis', mapping: 'primary', underlying: 'market-researcher' },
  { id: 'lead-intelligence', roleId: 'lead-intelligence', mapping: 'primary', underlying: 'sales-pipeline-analyst' },
  { id: 'campaign-strategy', roleId: 'campaign-strategy', mapping: 'primary', underlying: 'strategist' },
  { id: 'campaign-planner', roleId: 'campaign-strategy', mapping: 'also', underlying: 'campaign-planner' },
  { id: 'copywriter', roleId: 'copywriter', mapping: 'primary', underlying: 'copywriter' },
  { id: 'data-analyst', roleId: 'data-analyst', mapping: 'primary', underlying: 'research-market-data-analyst' },
  { id: 'quality-assurance', roleId: 'qa', mapping: 'primary', underlying: 'ops-quality-assurance-director' },
  { id: 'security-privacy', roleId: 'security-privacy', mapping: 'code', underlying: null },
  { id: 'verification', roleId: 'qa', mapping: 'also', underlying: 'verifier' },
];

/** Registry roles that exist in the engine but are not one of the twelve app agents. */
export const OTHER_ROLES: RoleId[] = ['intake', 'challenge', 'reporting', 'code-review'];

export function buildAgents(lastRun: string | null): Agent[] {
  return AGENT_DEFS.map((d) => {
    const r = ROLES[d.roleId];
    return {
      id: d.id,
      roleId: d.roleId,
      mapping: d.mapping,
      underlyingAgent: d.underlying,
      role: r,
      skills: d.underlying ? AGENT_SKILLS[d.underlying] ?? [] : [],
      // Never "running": code roles are offline code, agent roles are idle stand-ins.
      state: r.runner ? 'idle-simulated' : 'offline-code',
      lastSimulatedRun: r.runner ? lastRun : null,
    };
  });
}

export const SKILLS: Skill[] = [
  { id: 'market-and-competitor-research', title: 'Market and competitor research', kind: 'foundation-method', path: 'docs/foundation/skills/market-and-competitor-research.md',
    summary: 'Demand, alternatives and competitor comparison from public pages and the Ad Library.', usedBy: ['market-researcher'], availability: 'offline' },
  { id: 'evidence-and-sources', title: 'Evidence and sources', kind: 'foundation-method', path: 'docs/foundation/skills/evidence-and-sources.md',
    summary: 'Source order, recording publisher, link and date, and confirming important figures.', usedBy: ['intake-analyst', 'market-researcher', 'meta-targeting-specialist', 'challenger', 'verifier', 'customer-researcher', 'audience-intent-analyst'], availability: 'offline' },
  { id: 'meta-audience-design', title: 'Meta audience design', kind: 'foundation-method', path: 'docs/foundation/skills/meta-audience-design.md',
    summary: 'Broad audience first, few clearly different others, options verified before use.', usedBy: ['meta-targeting-specialist', 'campaign-planner'], availability: 'offline' },
  { id: 'segmentation-and-intent', title: 'Segmentation and buying intent', kind: 'foundation-method', path: 'docs/foundation/skills/segmentation-and-intent.md',
    summary: 'Segments by need and situation, scored with visible reasons, and the intent ladder.', usedBy: ['strategist', 'audience-intent-analyst'], availability: 'offline' },
  { id: 'strategy-and-testing', title: 'Strategy and testing', kind: 'foundation-method', path: 'docs/foundation/skills/strategy-and-testing.md',
    summary: 'A test states its question, one difference, measure, minimum evidence and stop rule.', usedBy: ['strategist', 'campaign-planner'], availability: 'offline' },
  { id: 'advertising-copy', title: 'Advertising copy', kind: 'foundation-method', path: 'docs/foundation/skills/advertising-copy.md',
    summary: 'One idea per ad: motive, proof, next step. Angles differ in the reason to buy.', usedBy: ['copywriter'], availability: 'offline' },
  { id: 'challenge-methods', title: 'Challenge methods', kind: 'foundation-method', path: 'docs/foundation/skills/challenge-methods.md',
    summary: 'Assumption list, opposite case, pre-mortem, outsider view and bias check.', usedBy: ['challenger'], availability: 'offline' },
  { id: 'customer-research-and-personas', title: 'Customer research and personas', kind: 'foundation-method', path: 'docs/foundation/skills/customer-research-and-personas.md',
    summary: 'Jobs to be done, buying forces, roles and personas.', usedBy: ['customer-researcher'], availability: 'offline' },
  { id: 'research', title: 'Audience research engine', kind: 'engine-module', path: 'src/intel/research.mjs',
    summary: 'Validates research input and output; weakens or rejects claims that break the label rules.', usedBy: ['market-research'], availability: 'locked-until-live' },
  { id: 'meta-tests', title: 'Meta audience test proposals', kind: 'engine-module', path: 'src/intel/meta-tests.mjs',
    summary: 'Turns segments into ad-set proposals with blockers and stop rules. Creates nothing in Meta.', usedBy: ['meta-audience'], availability: 'offline' },
  { id: 'competitors', title: 'Competitor analysis', kind: 'engine-module', path: 'src/intel/competitors.mjs',
    summary: 'Organises sourced competitor observations into themes. Invents nothing.', usedBy: ['competitor-analysis'], availability: 'offline' },
  { id: 'leads', title: 'Lead quality analysis', kind: 'engine-module', path: 'src/intel/leads.mjs',
    summary: 'Qualified rate per ad set with a 95% Wilson interval, from anonymous records only.', usedBy: ['lead-intelligence'], availability: 'offline' },
  { id: 'recommend', title: 'Campaign recommendations', kind: 'engine-module', path: 'src/intel/recommend.mjs',
    summary: 'Keep, Fix, Stop or Wait advice adjusted for lead quality. Advice is not approval.', usedBy: ['campaign-strategy'], availability: 'offline' },
  { id: 'report', title: 'Automated reports', kind: 'engine-module', path: 'src/intel/report.mjs',
    summary: 'Twelve-section report; a missing part says "Not available" and why.', usedBy: ['reporting'], availability: 'offline' },
  { id: 'gateway', title: 'Research provider gateway', kind: 'engine-module', path: 'src/intel/gateway.mjs',
    summary: 'The only door to an outside research service. Design stage: stand-in services only.', usedBy: ['market-research'], availability: 'locked-until-live' },
  { id: 'security', title: 'Privacy review', kind: 'engine-module', path: 'src/orchestration/security.mjs',
    summary: 'Scans every output for personal data, secrets and folder paths. Same answer every time.', usedBy: ['security-privacy'], availability: 'offline' },
];
