// ONE agent directory, by department. It extends the engine's registry: every
// agent that already exists (an engine role, an engine foundation agent, or one
// of the 62 global agent definitions in ~/.claude/agents) is linked to it, and
// only truly missing roles are marked "new". Where two requested agents would do
// the same job they are merged, and the merge is written in `mergedFrom`.
//
// No agent here is a live AI agent. With no provider connected, an agent's work
// in this app is a labelled simulation. Agents cannot raise their own permissions
// (see permissions.ts), and finance and trading-education agents have no
// payment, trading or transfer capability at all. The catalogue covers marketing,
// research, creative, strategy and finance-analysis work only (2026-12-12).

import { FORBIDDEN_CAPABILITIES, type ForbiddenCapability, type Level } from './permissions';
import { skillById } from './skills';
import { ROLE_IDS, type RoleId } from '@/api/types';

export const DEPARTMENTS = [
  { id: 'orchestration', name: 'Orchestration', nameAr: 'التنسيق' },
  { id: 'executive', name: 'Executive and strategy', nameAr: 'الإدارة والاستراتيجية' },
  { id: 'marketing', name: 'Marketing and growth', nameAr: 'التسويق والنمو' },
  { id: 'research', name: 'Research and intelligence', nameAr: 'البحث والاستخبارات' },
  { id: 'creative', name: 'Creative and media', nameAr: 'الإبداع والإعلام' },
  { id: 'finance', name: 'Finance and business operations', nameAr: 'المالية وعمليات الأعمال' },
] as const;
export type DepartmentId = (typeof DEPARTMENTS)[number]['id'];

export type AgentSource =
  | { kind: 'engine-role'; ref: string }
  | { kind: 'engine-foundation'; ref: string }
  | { kind: 'global-agent'; ref: string }
  | { kind: 'new-definition'; ref: null };

export interface AgentProfile {
  id: string;
  name: string;
  nameAr: string;
  department: DepartmentId;
  specialisation: string;
  mission: string;
  responsibilities: string[];
  taskTypes: string[];
  skills: string[];
  inputs: string[];
  output: string;
  /** The measurable thing this agent produces. */
  measurableOutput: string;
  tools: string[];
  permissions: Level[];
  forbidden: ForbiddenCapability[];
  model: { needs: 'reasoning' | 'general' | 'fast' | 'none (code)'; note: string };
  dependencies: string[];
  quality: string[];
  limitations: string[];
  version: string;
  status: 'existing' | 'new';
  /** Every agent runs as a labelled simulation until a provider is connected. */
  runState: 'simulated-only' | 'code-offline';
  source: AgentSource;
  also?: string[];
  mergedFrom?: string[];
}

type Opts = Partial<Pick<AgentProfile, 'responsibilities' | 'taskTypes' | 'skills' | 'inputs' | 'tools' | 'permissions' | 'dependencies' | 'quality' | 'limitations' | 'also' | 'mergedFrom' | 'runState'>> & {
  src?: AgentSource; model?: AgentProfile['model']['needs']; measure?: string;
};

const DEFAULTS: Record<DepartmentId, { tasks: string[]; skills: string[]; model: AgentProfile['model']['needs'] }> = {
  orchestration: { tasks: ['plan', 'coordinate', 'review'], skills: ['challenge-methods'], model: 'reasoning' },
  executive: { tasks: ['plan', 'decide', 'prioritise'], skills: ['strategy-and-testing', 'challenge-methods'], model: 'reasoning' },
  marketing: { tasks: ['research', 'plan', 'write', 'analyse'], skills: ['market-and-competitor-research'], model: 'general' },
  research: { tasks: ['research', 'verify', 'synthesise', 'analyse'], skills: ['csv-analysis'], model: 'reasoning' },
  creative: { tasks: ['create', 'design', 'write'], skills: ['advertising-copy'], model: 'general' },
  finance: { tasks: ['analyse', 'estimate', 'report'], skills: ['csv-analysis'], model: 'reasoning' },
};

const NO_MONEY: ForbiddenCapability[] = ['payments', 'trading', 'money-transfer', 'brokerage-access', 'ad-spend'];

function ag(department: DepartmentId, id: string, name: string, nameAr: string, specialisation: string, mission: string, output: string, o: Opts = {}): AgentProfile {
  const d = DEFAULTS[department];
  const src: AgentSource = o.src ?? { kind: 'new-definition', ref: null };
  const limitations = [
    'No AI provider is connected: work shown in the app is a labelled simulation.',
    ...(department === 'finance' ? ['Analysis and estimates only. Cannot execute payments, investments or any financial transaction.'] : []),
    ...(o.limitations ?? []),
  ];
  return {
    id, name, nameAr, department, specialisation, mission,
    responsibilities: o.responsibilities ?? [mission],
    taskTypes: o.taskTypes ?? d.tasks,
    skills: [...new Set(['evidence-and-sources', ...(o.skills ?? d.skills)])],
    inputs: o.inputs ?? ['Objective and sub-task from the Chief Orchestrator', 'This project\'s knowledge (read-only)'],
    output, measurableOutput: o.measure ?? output,
    tools: o.tools ?? ['Project knowledge (read)'],
    permissions: o.permissions ?? ['read'],
    forbidden: department === 'finance' ? [...FORBIDDEN_CAPABILITIES] : [...NO_MONEY, 'credential-collection', 'attack-real-systems'],
    model: { needs: o.model ?? d.model, note: 'Chosen by the model router once a provider is connected.' },
    dependencies: o.dependencies ?? [],
    quality: o.quality ?? ['Every claim carries an evidence label', 'Sources are cited with a checked-on date', 'States what would prove it wrong'],
    limitations,
    version: '1.0.0',
    status: src.kind === 'new-definition' ? 'new' : 'existing',
    runState: o.runState ?? 'simulated-only',
    source: src,
    also: o.also,
    mergedFrom: o.mergedFrom,
  };
}

const er = (ref: string): AgentSource => ({ kind: 'engine-role', ref });
const ef = (ref: string): AgentSource => ({ kind: 'engine-foundation', ref });
const ga = (ref: string): AgentSource => ({ kind: 'global-agent', ref });

export const AGENTS: AgentProfile[] = [
  // ---------- Orchestration ----------
  ag('orchestration', 'chief-orchestrator', 'Chief Intelligence Orchestrator', 'المنسق الرئيسي', 'Planning, delegation and consolidation',
    'Breaks an objective into tasks, picks departments, agents and skills, tracks dependencies, runs independent review, resolves conflicts (a block beats a pass) and consolidates one deliverable for the owner.',
    'Plan, task list with dependencies, decision record and consolidated report', {
      src: er('chief-orchestrator'), runState: 'code-offline', model: 'none (code)',
      also: ['ops-chief-of-staff (global agent)'],
      mergedFrom: ['Chief of Staff', 'Task Planner', 'Agent Coordinator', 'Conflict Resolver'],
      responsibilities: ['Understand the objective and split it into tasks', 'Choose the fewest agents and skills that cover the task', 'Track dependencies and status', 'Request independent review of important outputs', 'Detect conflicting recommendations', 'Keep a decision record'],
      measure: 'A plan whose every task has an owner agent, a dependency list and a review step',
      skills: ['challenge-methods'],
    }),
  ag('orchestration', 'quality-controller', 'Quality Assurance Reviewer', 'مراجع الجودة', 'Independent review',
    'Checks facts, numbers, sources and compliance of other agents\' outputs. Reports; never rewrites.', 'Review verdict: pass, revise or block, with issues', {
      src: er('qa'), also: ['ops-quality-assurance-director (global)', 'verifier (foundation)'], mergedFrom: ['Quality Controller'],
      skills: ['challenge-methods'], measure: 'Verdict plus a list of issues, each tied to a claim',
    }),
  ag('orchestration', 'challenger', 'Challenger', 'المُتحدّي', 'Trying to prove plans wrong', 'Looks for the strongest reason a plan will fail before money or time is spent.', 'Challenge review with verdict', {
    src: er('challenge'), skills: ['challenge-methods'],
  }),
  ag('orchestration', 'security-privacy', 'Security and Privacy Reviewer', 'مراجع الأمن والخصوصية', 'Privacy scan and AI safety',
    'Scans every output for personal data, secrets and sensitive traits before anything is shown or leaves. Always runs last.', 'Privacy verdict: pass or block, with findings', {
      src: er('security-privacy'), runState: 'code-offline', model: 'none (code)', skills: ['engine-privacy', 'copy-compliance'],
      mergedFrom: ['AI Safety and Privacy Reviewer', 'Privacy and Data Protection Specialist', 'Security reviewer'],
    }),
  ag('orchestration', 'intake', 'Intake Analyst', 'محلل المتطلبات', 'Brief clarification', 'Restates the brief and lists missing information. Sees the brief only.', 'Restated brief and a gap list', { src: er('intake') }),
  ag('orchestration', 'report-builder', 'Reporting Agent', 'وكيل التقارير', 'Report assembly', 'Assembles the final report and shows every block, gap and owner decision.', 'Referenced report', {
    src: er('reporting'), skills: ['engine-report'],
  }),
  // An engine role (registry.ts), kept so every engine role has an entry in this directory.
  ag('orchestration', 'code-review', 'Code Reviewer', 'مراجع الشيفرة', 'Code quality', 'Reviews changes for bugs, clarity and maintainability.', 'Review comments ranked by severity', { src: er('code-review') }),

  // ---------- A. Executive and strategy ----------
  ag('executive', 'business-strategy', 'Business Strategy', 'استراتيجية الأعمال', 'Positioning and direction', 'Turns goals and evidence into a strategy with options, trade-offs and tests.', 'Strategy memo with 2-3 options and a recommended test', {
    src: ef('strategist'), also: ['strategy-venture-innovation (global)'],
  }),
  ag('executive', 'planning-prioritization', 'Planning and Prioritization', 'التخطيط وترتيب الأولويات', 'Backlogs and sequencing', 'Orders work by value, effort and risk.', 'Prioritised backlog with reasons', { src: ga('product-sprint-prioritizer') }),
  ag('executive', 'decision-support', 'Decision Support', 'دعم القرار', 'Decision analysis', 'Lays out options, criteria, evidence and risks so the owner decides; never decides for the owner.', 'Decision matrix with evidence labels', {
    skills: ['strategy-and-testing', 'challenge-methods'],
  }),
  ag('executive', 'project-management', 'Project Management', 'إدارة المشاريع', 'Delivery', 'Turns a plan into tasks with owners, deadlines, risks and acceptance criteria.', 'Task plan with dates and risks', { src: ga('project-manager-senior') }),
  ag('executive', 'operations-process', 'Operations and Process Improvement', 'العمليات وتحسين الإجراءات', 'Operations', 'Maps how work is done today and proposes measurable process improvements.', 'Process map with improvement proposals', {
    mergedFrom: ['Operations Manager', 'Business Process Improvement'],
  }),

  // ---------- B. Marketing and growth ----------
  ag('marketing', 'marketing-director', 'Marketing Director', 'مدير التسويق', 'Marketing leadership', 'Sets marketing goals, picks channels and reviews the plan as a whole.', 'Marketing plan with goals, channels and budget ceilings (advice only)', {
    mergedFrom: ['CMO'], dependencies: ['market-research', 'campaign-strategy'], skills: ['strategy-and-testing'],
  }),
  ag('marketing', 'market-research', 'Market Research', 'أبحاث السوق', 'Markets', 'Describes the market with sourced findings (engine research module).', 'Audience research document (ai-collector-audience-research v1)', {
    src: er('market-research'), also: ['market-researcher (foundation)'], skills: ['market-and-competitor-research', 'engine-research'],
  }),
  ag('marketing', 'customer-research', 'Customer Research', 'أبحاث العملاء', 'Customers and personas', 'Builds personas and pain points from evidence, marking assumptions.', 'Persona set with evidence labels', {
    src: ef('customer-researcher'), also: ['audience-intent-analyst (foundation)'], skills: ['customer-research-and-personas', 'segmentation-and-intent'],
  }),
  ag('marketing', 'meta-ads', 'Meta Ads Specialist', 'أخصائي إعلانات ميتا', 'Meta audiences and ad sets', 'Turns segments into ad-set proposals; options stay unverified until checked in Ads Manager. Never changes ads or spends.', 'Audience test plan (proposals only)', {
    src: er('meta-audience'), also: ['meta-targeting-specialist (foundation)', 'paid-media-paid-social-strategist (global)'],
    skills: ['meta-audience-design', 'engine-meta-tests'], dependencies: ['market-research'], mergedFrom: ['Meta audience intelligence'],
  }),
  ag('marketing', 'google-ads', 'Google Ads Specialist', 'أخصائي إعلانات جوجل', 'Search and Performance Max', 'Plans search campaigns, keywords and negatives. Proposals only.', 'Campaign structure proposal', {
    src: ga('paid-media-ppc-strategist'), also: ['paid-media-search-query-analyst (global)'],
  }),
  ag('marketing', 'tiktok-ads', 'TikTok Ads Specialist', 'أخصائي إعلانات تيك توك', 'TikTok', 'Plans TikTok creative and ad tests. Proposals only.', 'TikTok test plan', { src: ga('marketing-tiktok-strategist'), also: ['paid-media-paid-social-strategist (global)'] }),
  ag('marketing', 'seo', 'SEO Specialist', 'أخصائي تحسين محركات البحث', 'Organic search', 'Audits pages and proposes keyword and content fixes.', 'SEO audit with prioritised fixes', { src: ga('marketing-seo-specialist') }),
  ag('marketing', 'content-strategy', 'Content Strategy', 'استراتيجية المحتوى', 'Editorial planning', 'Plans content pillars and a calendar per channel.', 'Content calendar', { src: ga('marketing-content-creator'), also: ['marketing-social-media-strategist (global)'] }),
  ag('marketing', 'copywriter', 'Copywriter', 'كاتب الإعلانات', 'Ad and page copy', 'Writes copy for each motive and objection; every draft passes the copy compliance check and owner approval.', 'Copy drafts with compliance results', {
    src: er('copywriter'), also: ['copywriter (foundation)'], skills: ['advertising-copy', 'copy-compliance'], dependencies: ['campaign-strategy'],
  }),
  ag('marketing', 'creative-strategy', 'Creative Strategy', 'الاستراتيجية الإبداعية', 'Ad creative testing', 'Designs creative concepts and a test matrix.', 'Creative test matrix', { src: ga('paid-media-creative-strategist') }),
  ag('marketing', 'conversion-optimization', 'Conversion Optimization', 'تحسين معدل التحويل', 'Landing pages and funnels', 'Finds friction in pages and forms and proposes A/B tests.', 'CRO report with test hypotheses', { src: ga('design-persona-walkthrough'), also: ['project-management-experiment-tracker (global)'] }),
  ag('marketing', 'campaign-strategy', 'Campaign Strategy and Planning', 'استراتيجية وتخطيط الحملات', 'Campaign plans', 'Decides what to test first, what to leave out and how success is measured.', 'Campaign recommendations (advice, needs owner approval)', {
    src: er('campaign-strategy'), also: ['strategist (foundation)', 'campaign-planner (foundation)'], mergedFrom: ['Campaign Planner', 'Campaign Optimizer'],
    skills: ['strategy-and-testing', 'engine-recommend'], dependencies: ['market-research', 'meta-ads', 'competitor-intelligence'],
  }),
  ag('marketing', 'campaign-performance', 'Campaign Performance Analyst', 'محلل أداء الحملات', 'Reporting and attribution', 'Reads exported ad results and says keep, fix or stop as advice.', 'Performance report with keep/fix/stop advice', {
    src: ga('ops-performance-analyst'), also: ['paid-media-tracking-specialist (global)'], mergedFrom: ['Attribution analyst'],
  }),
  ag('marketing', 'lead-quality', 'Lead Quality Analyst', 'محلل جودة العملاء المحتملين', 'Lead scoring', 'Scores lead quality per ad set from outcomes the owner supplies (Wilson interval, minimum 30).', 'Lead quality table with verdicts', {
    src: er('lead-intelligence'), also: ['sales-pipeline-analyst (global)', 'sales-crm-lead-ops (global)'], skills: ['engine-leads'], mergedFrom: ['Lead Intelligence', 'CRM Analyst'],
  }),

  // ---------- E. Research and intelligence ----------
  ag('research', 'web-research', 'Web Research', 'البحث على الويب', 'Public sources', 'Finds and compares official and trusted public sources. Needs a connected search provider.', 'Source list with checked-on dates', {
    mergedFrom: ['Deep Research'], also: ['product-trend-researcher (global)'],
  }),
  ag('research', 'technical-research', 'Technical Research', 'البحث التقني', 'Technical topics', 'Researches tools, libraries and standards from official documentation.', 'Technical brief with official links'),
  ag('research', 'competitor-intelligence', 'Competitor Intelligence', 'استخبارات المنافسين', 'Competitors', 'Compares public competitors on positioning, offers and angles.', 'Competitor analysis (ai-collector-competitor-analysis)', {
    src: er('competitor-analysis'), skills: ['market-and-competitor-research', 'engine-competitors'],
  }),
  ag('research', 'data-analyst', 'Data Analyst', 'محلل البيانات', 'Numbers', 'Runs the numbers and states what the data does and does not support.', 'Analysis with method and caveats', {
    src: er('data-analyst'), also: ['research-market-data-analyst (global)'], mergedFrom: ['Financial Data Analyst'],
  }),
  ag('research', 'data-visualization', 'Data Visualization', 'تصوير البيانات', 'Charts', 'Turns analysis into honest, accessible charts with a table view.', 'Chart spec with table', { skills: ['cc-dataviz'] }),
  ag('research', 'fact-verification', 'Fact Verification', 'التحقق من الحقائق', 'Verification', 'Checks each claim against its source; downgrades anything unsupported.', 'Verification table', {
    src: ef('verifier'), mergedFrom: ['Source Verification'],
  }),
  ag('research', 'research-synthesis', 'Research Synthesis', 'تجميع الأبحاث', 'Synthesis', 'Combines verified findings, flags contradictions and outdated sources.', 'Synthesis report with contradiction list', { dependencies: ['fact-verification'] }),

  // ---------- F. Creative and media ----------
  ag('creative', 'brand-identity', 'Brand Identity', 'الهوية التجارية', 'Brand', 'Defines and guards voice, visual rules and positioning.', 'Brand guide', { src: ga('design-brand-guardian') }),
  ag('creative', 'graphic-design', 'Graphic Design Assistant', 'مساعد التصميم الجرافيكي', 'Layouts', 'Prepares layouts and design briefs.', 'Design brief', { src: ga('design-image-design-producer') }),
  ag('creative', 'image-generation', 'Image Generation', 'توليد الصور', 'Image prompts', 'Writes image prompts; generation needs a connected image provider and approval for paid use.', 'Prompt set', { src: ga('design-image-prompt-engineer') }),
  ag('creative', 'video-strategy', 'Video Strategy', 'استراتيجية الفيديو', 'Video', 'Plans scripts, hooks and formats for short video.', 'Video brief and script', { src: ga('ops-video-producer'), also: ['marketing-video-optimization-specialist (global)'] }),
  ag('creative', 'social-content', 'Social Media Content', 'محتوى وسائل التواصل', 'Social posts', 'Drafts social posts per platform. Never publishes.', 'Post drafts', { src: ga('marketing-social-media-strategist') }),
  ag('creative', 'presentation-design', 'Presentation and Document Designer', 'مصمم العروض والمستندات', 'Decks and documents', 'Structures decks and documents for clarity.', 'Deck outline', { src: ga('design-visual-storyteller'), skills: ['cc-pptx', 'cc-docx'] }),

  // ---------- H. Finance and business operations (analysis only) ----------
  ag('finance', 'business-analyst', 'Business Analyst', 'محلل الأعمال', 'Requirements and metrics', 'Defines business requirements and the metrics that show success.', 'Requirements and KPI sheet'),
  ag('finance', 'budget-planning', 'Budget Planning', 'تخطيط الميزانية', 'Budgets', 'Builds budget estimates and scenarios. Never spends or pays.', 'Budget estimate with assumptions labelled'),
  ag('finance', 'cost-monitoring', 'Cost Monitoring', 'مراقبة التكاليف', 'Costs', 'Tracks estimated and actual costs from data the owner supplies.', 'Cost report', { src: ga('ops-ai-systems-engineer') }),
  ag('finance', 'revenue-performance', 'Revenue and Performance Analyst', 'محلل الإيرادات والأداء', 'Revenue', 'Analyses revenue and performance trends from supplied data.', 'Revenue analysis', { src: ga('sales-pipeline-analyst') }),

];

export function agentById(id: string) { return AGENTS.find((a) => a.id === id); }

/** The engine registry role an agent maps to, or null (a catalogue entry only). */
export function engineRoleOf(a: AgentProfile): RoleId | null {
  return a.source.kind === 'engine-role' && (ROLE_IDS as readonly string[]).includes(a.source.ref ?? '') ? (a.source.ref as RoleId) : null;
}
/** Only agents with an engine role can run (in the engine's orchestrator). Others show "Not runnable yet". */
export const isRunnable = (a: AgentProfile) => engineRoleOf(a) !== null;

/** Schema check: required fields, unique IDs, resolvable skills and dependencies, no money powers. */
export function validateAgents(list: AgentProfile[] = AGENTS): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  const roleIds = new Set<string>(ROLE_IDS);
  for (const a of list) {
    if (ids.has(a.id)) problems.push(`duplicate agent id ${a.id}`);
    ids.add(a.id);
    const required: (keyof AgentProfile)[] = ['id', 'name', 'nameAr', 'department', 'specialisation', 'mission', 'output', 'measurableOutput', 'version'];
    for (const k of required) if (!a[k]) problems.push(`${a.id}: missing ${k}`);
    if (!a.responsibilities.length || !a.taskTypes.length || !a.skills.length || !a.inputs.length) problems.push(`${a.id}: empty list field`);
    for (const s of a.skills) if (!skillById(s)) problems.push(`${a.id}: unknown skill ${s}`);
    if (a.source.kind === 'engine-role' && !roleIds.has(a.source.ref)) problems.push(`${a.id}: unknown engine role ${a.source.ref}`);
    if ((a.status === 'new') !== (a.source.kind === 'new-definition')) problems.push(`${a.id}: status does not match source`);
    if (a.department === 'finance') {
      if (a.permissions.some((p) => !['read', 'execute-sandbox'].includes(p))) problems.push(`${a.id}: finance agent has more than analysis permissions`);
      for (const f of ['payments', 'trading', 'money-transfer', 'brokerage-access'] as const) if (!a.forbidden.includes(f)) problems.push(`${a.id}: must forbid ${f}`);
    }
    if (a.permissions.some((p) => ['connect-external', 'access-external-data', 'publish-deploy'].includes(p))) problems.push(`${a.id}: agents cannot hold backend permissions in this build`);
  }
  for (const a of list) for (const d of a.dependencies) if (!ids.has(d)) problems.push(`${a.id}: unknown dependency ${d}`);
  return problems;
}
