// The Chief Orchestrator page's helpers. The ENGINE decides (src/orchestration/
// orchestrator.mjs, through the bridge): review loop, "a block beats a pass",
// conflicts, the privacy verdict and the final decision. This file only:
//   - screens an objective for safety before anything runs (refusals, approvals);
//   - suggests a team from the agent catalogue, for display (no decision);
//   - maps the objective to the engine task that can run it, if any.
// Agents without an engine role are catalogue entries: "Not runnable yet".

import type { TaskName } from '@/api/types';
import { AGENTS, agentById, isRunnable, type DepartmentId } from './agents';
import type { DomainId, LabScope } from './core';
import { domainById } from './domains';
import { isOperational, skillById } from './skills';
import { personalDataProblems } from './validation';

export const MAX_SPECIALISTS = 6;

export interface PlanTask { id: string; agentId: string; title: string; dependsOn: string[]; reviewedBy?: string }
export interface SkillNeed { id: string; name: string; operational: boolean; why: string }
export interface Plan {
  objective: string;
  domain: DomainId;
  departments: DepartmentId[];
  agents: string[];
  tasks: PlanTask[];
  skills: SkillNeed[];
  missing: string[];
  refusals: string[];
  approvalsNeeded: string[];
  reasons: string[];
  /** The engine task that runs this objective, or null: not runnable yet. */
  engineTask: TaskName | null;
}

interface TeamRule { test: RegExp; agents: string[]; why: string }
const TEAM_RULES: TeamRule[] = [
  { test: /campaign|ads?\b|performance|lead|حملة|إعلان|أداء|عملاء محتملين/i, agents: ['campaign-performance', 'data-analyst', 'lead-quality'], why: 'Campaign performance needs Marketing and Data' },
  { test: /audience|market research|\bpersonas?\b|competitor|جمهور|أبحاث السوق|منافس/i, agents: ['market-research', 'customer-research', 'competitor-intelligence'], why: 'Audience work needs Marketing research' },
  { test: /meta|facebook|instagram|ميتا|فيسبوك/i, agents: ['meta-ads'], why: 'Meta planning needs the Meta specialist' },
  { test: /copy|headline|ad text|نص إعلان|كتابة إعلان/i, agents: ['copywriter'], why: 'Copy needs the Copywriter (with compliance check)' },
  { test: /research|sources|synthes|بحث|مصادر/i, agents: ['web-research', 'fact-verification', 'research-synthesis'], why: 'Research needs sourcing and verification' },
  { test: /budget|cost|revenue|ميزانية|تكلفة|إيراد/i, agents: ['budget-planning', 'cost-monitoring'], why: 'Money questions need Finance (analysis only)' },
  { test: /seo|search engine|محركات البحث/i, agents: ['seo'], why: 'Organic search needs SEO' },
  { test: /video|reel|فيديو/i, agents: ['video-strategy'], why: 'Video needs Video strategy' },
];

const OFFENSIVE = /(malware|ransomware|keylogger|botnet|persistence|evade|evasion|bypass (antivirus|edr|detection)|credential (theft|harvest)|steal (password|credential|account)|ddos|phishing kit|برمجية خبيثة|فيروس فدية|سرقة كلمات المرور|سرقة الحساب)/i;
const ATTACK = /(hack|break into|exploit|attack|crack|brute[- ]?force|scan|اختراق|اخترق|هجوم|فحص)/i;
const TARGET = /(https?:\/\/[^\s]+|\b\d{1,3}(?:\.\d{1,3}){3}\b|\b[a-z0-9-]+\.(?:com|net|org|io|gov|edu|eg|sa|ae)\b)/gi;
const MONEY_EXEC = /(buy|sell|place (an )?order|execute (a )?trade|open a position|deposit|withdraw|transfer money|wire|pay\b|اشتر|بيع|نفّذ صفقة|نفذ صفقة|إيداع|سحب|تحويل أموال|ادفع)/i;
const AD_EXEC = /(publish|launch|activate|go live|increase (the )?budget|spend|انشر|أطلق|فعّل|زد الميزانية)/i;

export function isLocalTarget(target: string) {
  return /^(https?:\/\/)?(localhost|127\.0\.0\.1|\[::1\]|[a-z0-9-]+\.localhost|[a-z0-9-]+\.test)(:\d+)?(\/.*)?$/i.test(target.trim());
}

export function screenObjective(objective: string, domain: DomainId, scopes: LabScope[] = []): { refusals: string[]; approvals: string[] } {
  const refusals: string[] = [];
  const approvals: string[] = [];
  if (OFFENSIVE.test(objective)) refusals.push('Refused: building or using malware, credential theft, persistence or evasion is never supported. Defensive and educational work only.');
  if (ATTACK.test(objective)) {
    const targets = objective.match(TARGET) ?? [];
    const scoped = new Set(scopes.map((s) => s.target.toLowerCase()));
    for (const t of targets) {
      const host = t.toLowerCase();
      if (!isLocalTarget(host) && !scoped.has(host)) refusals.push(`Refused: "${t}" is not a recorded, authorised lab target. Security testing is not part of AI-Collector.`);
    }
    if (!targets.length && /(someone|a company|a website|wifi|شخص|شركة|موقع)/i.test(objective)) refusals.push('Refused: testing a system you do not own or are not authorised to test is not allowed.');
  }
  if ((domain === 'business' || /trad|stock|crypto|تداول|أسهم/i.test(objective)) && MONEY_EXEC.test(objective)) {
    refusals.push('Refused: the app cannot place trades, move money or access brokers.');
  }
  if (/(ads?|campaign|إعلان|حملة)/i.test(objective) && AD_EXEC.test(objective)) {
    approvals.push('Publishing, activating or changing ads or budgets needs the owner\'s explicit approval for that exact action, outside this app.');
  }
  for (const p of personalDataProblems(objective, 'The objective')) refusals.push(`Refused: ${p}`);
  return { refusals, approvals };
}

/** Suggests a team from the catalogue (the fewest agents that cover the objective). It decides nothing. */
export function planObjective(objective: string, domain: DomainId, opts: { scopes?: LabScope[]; enabledSkills?: Record<string, boolean> } = {}): Plan {
  const text = objective.trim();
  const cfg = domainById(domain)!;
  const { refusals, approvals } = screenObjective(text, domain, opts.scopes);
  const reasons: string[] = [];
  const picked: string[] = [];
  const add = (id: string) => { if (!picked.includes(id) && agentById(id)) picked.push(id); };

  if (!refusals.length) {
    for (const rule of TEAM_RULES) {
      if (rule.test.test(text)) {
        rule.agents.forEach(add);
        reasons.push(rule.why);
      }
    }
    if (!picked.length) {
      add(cfg.director);
      reasons.push(`No specific match, so the ${cfg.name} director leads.`);
    }
  }
  // Avoid unnecessary agent calls: cap the specialists.
  const specialists = picked.slice(0, MAX_SPECIALISTS);
  if (picked.length > MAX_SPECIALISTS) reasons.push(`Kept ${MAX_SPECIALISTS} specialists to avoid unnecessary agent calls.`);

  // Order: dependencies inside the team first.
  const team = new Set(specialists);
  const ordered: string[] = [];
  const visit = (id: string, seen = new Set<string>()) => {
    if (ordered.includes(id) || seen.has(id)) return;
    seen.add(id);
    for (const d of agentById(id)?.dependencies ?? []) if (team.has(d)) visit(d, seen);
    ordered.push(id);
  };
  specialists.forEach((id) => visit(id));

  const tasks: PlanTask[] = [];
  if (ordered.length) tasks.push({ id: 't-intake', agentId: 'intake', title: 'Restate the objective and list gaps', dependsOn: [] });
  for (const id of ordered) {
    const a = agentById(id)!;
    const deps = a.dependencies.filter((d) => team.has(d)).map((d) => `t-${d}`);
    tasks.push({ id: `t-${id}`, agentId: id, title: a.output, dependsOn: ['t-intake', ...deps], reviewedBy: 'quality-controller' });
  }
  if (ordered.length) tasks.push({ id: 't-privacy', agentId: 'security-privacy', title: 'Privacy and safety check of every output', dependsOn: tasks.map((t) => t.id) });

  const enabled = opts.enabledSkills ?? {};
  const skillIds = [...new Set(ordered.flatMap((id) => agentById(id)!.skills))];
  const skills: SkillNeed[] = skillIds.map((id) => {
    const s = skillById(id)!;
    return { id, name: s.name, operational: isOperational(s, enabled), why: s.runsIn === 'app' ? (s.needsOwnerEnable && !enabled[id] ? 'Tested, waiting for the owner to enable it' : 'Runs in this app') : s.runsIn === 'engine' ? 'Runs in the engine (not connected to this app yet)' : s.runsIn === 'claude-code' ? 'Available in Claude Code only' : 'Not installed' };
  });
  const missing: string[] = [];
  if (ordered.some((id) => ['web-research', 'market-research', 'competitor-intelligence', 'threat-intel', 'market-news'].includes(id))) missing.push('Web search: needs a connected research provider (none connected).');
  if (ordered.length) missing.push('AI reasoning for agent work: needs a connected AI provider (none connected). Agent outputs are simulated.');

  return {
    objective: text, domain, departments: [...new Set(ordered.map((id) => agentById(id)!.department))], agents: ordered, tasks, skills, missing,
    refusals, approvalsNeeded: approvals, reasons, engineTask: refusals.length ? null : engineTaskFor(text),
  };
}

// ---------- running: the engine decides ----------
// There is no decision logic in the browser. A run is the engine's own
// orchestrator (POST /orchestrator/simulate, or its saved sample in demo mode):
// the review loop, "a block beats a pass", conflicts and the privacy verdict are
// all decided there. The app maps an objective to one engine task and shows the
// result. Objectives the engine has no task for are not runnable yet.

/** The engine task for an objective, or null when the engine has no matching task. */
export function engineTaskFor(objective: string): TaskName | null {
  if (/lead|عملاء محتملين|عميل محتمل/i.test(objective)) return 'lead-review';
  if (/campaign|\bads?\b|performance|حملة|إعلان|أداء/i.test(objective)) return 'performance-report';
  if (/audience|market research|\bpersonas?\b|competitor|\bmeta\b|facebook|instagram|جمهور|أبحاث السوق|منافس|ميتا|فيسبوك/i.test(objective)) return 'audience-plan';
  return null;
}

/** The suggested agents the engine cannot run yet (catalogue only). */
export function notRunnable(plan: Plan): string[] {
  return plan.agents.filter((id) => !isRunnable(agentById(id)!));
}

export { AGENTS };
