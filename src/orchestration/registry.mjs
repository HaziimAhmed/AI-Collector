// The AI-Collector team. Each role says which existing agent (or code) does its
// job, what it may see, and what it must return. Existing agents are reused;
// only two roles are new in this project: the chief orchestrator and security
// and privacy. Nothing here installs or runs anything.

// Permissions granted to every role in this build. Web search, spending,
// publishing and outside calls stay off until the owner approves live operation.
export const LOCKED = Object.freeze({ web: false, spend: false, publish: false, external: false });

// source: 'foundation' (docs/foundation/agents), 'global' (~/.claude/agents),
//         'project-new' (created here), 'built-in' (a Claude Code skill, dev use only)
// needs:  roles that must finish first (hard requirement)
// after:  roles that go first when they are part of the same task (optional)
// reads:  what the runner may receive from the owner: 'brief' or 'leads'
// reviews: for reviewers, the role whose output they judge
export const ROLES = Object.freeze({
  'chief-orchestrator': {
    source: 'project-new', agent: null, runner: false, needs: [], reads: [], outputType: null,
    job: 'Chooses the team for a task, passes each agent only what it needs, collects results, and reports. It writes no content.',
  },
  intake: {
    source: 'foundation', agent: 'intake-analyst', runner: true, needs: [], reads: ['brief'],
    outputType: 'ai-collector-intake',
    job: 'Restates the brief and lists gaps. Sees the brief only.',
  },
  'market-research': {
    source: 'foundation', agent: 'market-researcher', skill: 'market-and-competitor-research', runner: true,
    needs: ['intake'], reads: ['brief'], outputType: 'ai-collector-audience-research',
    job: 'Describes the market and produces the sourced research document through src/intel/research.mjs.',
  },
  'competitor-analysis': {
    source: 'foundation', agent: 'market-researcher', skill: 'market-and-competitor-research', runner: true,
    needs: ['intake'], reads: ['brief'], outputType: 'ai-collector-competitor-analysis',
    job: 'Compares public competitors on positioning, offers, messages and angles (src/intel/competitors.mjs).',
  },
  'meta-audience': {
    source: 'foundation', agent: 'meta-targeting-specialist', runner: true,
    needs: ['market-research'], reads: [], outputType: 'ai-collector-meta-audience-plan',
    job: 'Turns segments into testable ad-set proposals. Options stay unverified until checked in Ads Manager.',
  },
  'lead-intelligence': {
    source: 'global', agent: 'sales-pipeline-analyst', runner: true, needs: [], reads: ['leads'],
    outputType: 'ai-collector-lead-quality',
    job: 'Scores lead quality from outcomes the owner supplies (src/intel/leads.mjs).',
  },
  'campaign-strategy': {
    source: 'foundation', agent: 'strategist', also: 'campaign-planner', runner: true,
    needs: ['market-research', 'meta-audience', 'competitor-analysis'], reads: [],
    outputType: 'ai-collector-campaign-recommendations',
    job: 'Decides what to test first, what to leave out, and how success is measured.',
  },
  challenge: {
    source: 'foundation', agent: 'challenger', runner: true, needs: ['campaign-strategy'], reads: [],
    outputType: 'ai-collector-challenge', reviews: 'campaign-strategy',
    job: 'Tries to show the plan is wrong. Sees results only, never other agents\' instructions.',
  },
  copywriter: {
    source: 'foundation', agent: 'copywriter', runner: true, needs: ['campaign-strategy'], reads: [],
    outputType: 'ai-collector-copy-draft',
    job: 'Writes ad copy for each audience\'s motive and objection.',
  },
  qa: {
    source: 'global', agent: 'ops-quality-assurance-director', also: 'verifier', runner: true,
    needs: ['copywriter', 'campaign-strategy', 'market-research'], reads: [],
    outputType: 'ai-collector-qa-review', reviews: 'copywriter',
    job: 'Checks facts, numbers, sources and compliance of the copy. Read-only: reports, never rewrites.',
  },
  'data-analyst': {
    source: 'global', agent: 'research-market-data-analyst', runner: true, needs: [],
    after: ['lead-intelligence'], reads: [], outputType: 'ai-collector-data-analysis',
    job: 'Runs the numbers and says what the data does and does not support.',
  },
  reporting: {
    source: 'global', agent: 'ops-performance-analyst', runner: true, needs: [],
    after: ['market-research', 'competitor-analysis', 'meta-audience', 'campaign-strategy', 'challenge',
      'copywriter', 'qa', 'lead-intelligence', 'data-analyst'],
    reads: [], outputType: 'ai-collector-report',
    job: 'Assembles the report (src/intel/report.mjs) and shows every block, gap and owner decision.',
  },
  'security-privacy': {
    source: 'project-new', agent: null, runner: false, needs: [], reads: [], outputType: 'ai-collector-privacy-review',
    job: 'Scans every output for personal data and secrets (src/orchestration/security.mjs). Always runs last.',
  },
  'code-review': {
    source: 'built-in', agent: 'code-review skill (Claude Code)', runner: false, needs: [], reads: [],
    outputType: null, job: 'Development use only. Not part of the runtime team.',
  },
});

// Which roles make up each kind of task, in any order (the planner sorts them).
export const TASKS = Object.freeze({
  'audience-plan': ['intake', 'market-research', 'competitor-analysis', 'meta-audience', 'campaign-strategy',
    'challenge', 'copywriter', 'qa', 'reporting'],
  'lead-review': ['lead-intelligence', 'data-analyst', 'reporting'],
  'performance-report': ['data-analyst', 'reporting'],
});

// Checks the registry itself. Returns a list of problems (empty when sound).
export function checkRegistry() {
  const problems = [];
  for (const [id, role] of Object.entries(ROLES)) {
    for (const dep of [...role.needs, ...(role.after ?? [])]) {
      if (!ROLES[dep]) problems.push(`${id} refers to unknown role ${dep}`);
    }
    if (role.reviews && !ROLES[role.reviews]) problems.push(`${id} reviews unknown role ${role.reviews}`);
    if (JSON.stringify(role.permissions ?? LOCKED) !== JSON.stringify(LOCKED)) problems.push(`${id} has wider permissions`);
  }
  for (const [name, tasks] of Object.entries(TASKS)) {
    for (const id of tasks) if (!ROLES[id]) problems.push(`task ${name} lists unknown role ${id}`);
  }
  return problems;
}
