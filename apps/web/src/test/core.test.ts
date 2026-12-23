import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AGENTS, validateAgents } from '@/core/agents';
import { SKILL_LIBRARY, isOperational, validateLibrary } from '@/core/skills';
import { HONEST_MAX, INTEGRATIONS, RateLimiter, validateIntegrations } from '@/core/integrations';
import { can, requestAgentPermission } from '@/core/permissions';
import { Core, PermissionError } from '@/core/core';
import { MemoryKV } from '@/core/storage';
import { ValidationError } from '@/core/validation';
import { checkCopy } from '@/core/copy';
import * as orchestrator from '@/core/orchestrator';
import { engineTaskFor, notRunnable, planObjective } from '@/core/orchestrator';
import { engineRoleOf, isRunnable } from '@/core/agents';
import { ROLE_IDS } from '@/api/types';
import { CONNECTED_PROVIDERS, route } from '@/core/router';
import { parseCsv, summarise } from '@/core/csv';
import { DOMAINS } from '@/core/domains';
import { agentById } from '@/core/agents';

const ENGINE = resolve(__dirname, '../../../..'); // the repository root, never a fixed folder
const GLOBAL_AGENTS = join(homedir(), '.claude', 'agents');

function signedIn(role: 'owner' | 'editor' | 'viewer' = 'owner') {
  const core = new Core(new MemoryKV());
  core.signIn(`demo-${role}`);
  return core;
}

describe('agent directory', () => {
  it('passes the profile schema: fields, unique ids, skills and dependencies resolve, no money powers', () => {
    expect(validateAgents()).toEqual([]);
    // Marketing, research, creative, strategy and finance only (the lab departments were removed 2026-12-12).
    expect(AGENTS.length).toBeGreaterThan(35);
    expect(AGENTS.length).toBeLessThan(60);
  });
  it('links reused agents to definitions that really exist', () => {
    if (existsSync(GLOBAL_AGENTS)) {
      const files = new Set(readdirSync(GLOBAL_AGENTS));
      for (const a of AGENTS) if (a.source.kind === 'global-agent') expect(files.has(`${a.source.ref}.md`), a.source.ref).toBe(true);
    }
    if (existsSync(ENGINE)) {
      for (const a of AGENTS) if (a.source.kind === 'engine-foundation') expect(existsSync(`${ENGINE}/docs/foundation/agents/${a.source.ref}.md`), a.source.ref).toBe(true);
    }
  });
  it('finance agents can only analyse', () => {
    for (const a of AGENTS.filter((x) => x.department === 'finance')) {
      expect(a.permissions.every((p) => p === 'read' || p === 'execute-sandbox')).toBe(true);
      expect(a.forbidden).toEqual(expect.arrayContaining(['payments', 'trading', 'money-transfer', 'brokerage-access']));
    }
  });
  it('every domain director exists', () => {
    for (const d of DOMAINS) expect(agentById(d.director), d.id).toBeTruthy();
  });
});

describe('skills library and integrations', () => {
  it('passes validation and keeps third-party skills at or below Under Review', () => {
    expect(validateLibrary()).toEqual([]);
    for (const s of SKILL_LIBRARY.filter((x) => x.source === 'third-party')) expect(['Discovered', 'Under Review', 'Rejected']).toContain(s.status);
  });
  it('never calls an uninstalled or disabled skill operational', () => {
    const internal = SKILL_LIBRARY.find((s) => s.id === 'copy-compliance')!;
    expect(isOperational(internal, {})).toBe(false);
    expect(isOperational(internal, { 'copy-compliance': true })).toBe(true);
    for (const s of SKILL_LIBRARY.filter((x) => x.runsIn !== 'app')) expect(isOperational(s, { [s.id]: true })).toBe(false);
  });
  it('cites engine skill files that exist', () => {
    if (!existsSync(ENGINE)) return;
    for (const s of SKILL_LIBRARY.filter((x) => x.source === 'engine-foundation')) expect(existsSync(`${ENGINE}/docs/foundation/skills/${s.id}.md`), s.id).toBe(true);
  });
  it('shows no integration as connected, tested or operational', () => {
    expect(validateIntegrations()).toEqual([]);
    for (const i of INTEGRATIONS) expect(HONEST_MAX).toContain(i.status);
  });
  it('rate limiter refills over time', () => {
    let t = 0;
    const rl = new RateLimiter(2, 1, () => t);
    expect([rl.tryTake(), rl.tryTake(), rl.tryTake()]).toEqual([true, true, false]);
    t = 1000;
    expect(rl.tryTake()).toBe(true);
  });
});

describe('permissions', () => {
  it('enforces roles, owner-only actions and backend-only levels', () => {
    expect(can('viewer', 'project.create').allowed).toBe(false);
    expect(can('editor', 'approval.decide').reason).toBe('owner-only');
    expect(can('owner', 'integration.connect').reason).toBe('needs-backend');
    expect(can('owner', 'publish').allowed).toBe(false);
    expect(can(null, 'task.create').reason).toBe('not-signed-in');
  });
  it('refuses an agent that tries to widen its own permissions', () => {
    const agent = agentById('copywriter')!;
    const out = requestAgentPermission(agent, 'publish-deploy', { kind: 'agent', id: agent.id });
    expect(out).toMatchObject({ granted: false, result: 'refused' });
    expect(out.reason).toMatch(/cannot grant themselves/);
  });
  it('refuses more than analysis for finance agents, even from the owner', () => {
    const agent = agentById('budget-planning')!;
    expect(requestAgentPermission(agent, 'edit', { kind: 'user', id: 'demo-owner', role: 'owner' }).result).toBe('refused');
  });
  it('turns an owner request into an approval request, never a grant', () => {
    const agent = agentById('seo')!;
    expect(requestAgentPermission(agent, 'edit', { kind: 'user', id: 'demo-owner', role: 'owner' })).toMatchObject({ granted: false, result: 'approval-requested' });
  });
});

describe('local core', () => {
  it('a viewer cannot create a project and the denial is logged', () => {
    const core = signedIn('viewer');
    expect(() => core.createProject({ name: 'Test', domain: 'marketing' })).toThrow(PermissionError);
    expect(core.audit()[0]).toMatchObject({ action: 'project.create', outcome: 'denied' });
  });
  it('validates project input and rejects personal data', () => {
    const core = signedIn();
    expect(() => core.createProject({ name: 'x', domain: 'marketing' })).toThrow(ValidationError);
    expect(() => core.createProject({ name: 'Call me', description: 'owner@example.com', domain: 'marketing' })).toThrow(/email/);
  });
  it('keeps knowledge separate between projects and between profiles', () => {
    const kv = new MemoryKV();
    const core = new Core(kv);
    core.signIn('demo-owner');
    const demo = core.activeProject()!;
    core.addKnowledge({ title: 'Demo note', content: 'only in demo', kind: 'note', label: 'Unverified Assumption' });
    const other = core.createProject({ name: 'Second project', domain: 'research' });
    expect(core.activeProject()!.id).toBe(other.id);
    expect(core.knowledge()).toEqual([]);
    core.setActiveProject(demo.id);
    expect(core.knowledge()).toHaveLength(1);
    core.signIn('demo-editor');
    expect(core.knowledge()).toEqual([]);
    expect(core.projects().some((p) => p.id === other.id)).toBe(false);
  });
  it('recording an approval decision executes nothing and is owner-only', () => {
    const core = signedIn();
    const req = core.requestApproval({ kind: 'account-connection', title: 'Connect HubSpot', target: 'hubspot', scopes: ['read'] });
    core.decideApproval(req.id, 'approved-recorded');
    expect(core.approvals()[0].status).toBe('approved-recorded');
    expect(core.audit()[0].detail).toMatch(/nothing was executed/);
    const editor = signedIn('editor');
    const r2 = editor.requestApproval({ kind: 'paid-usage', title: 'x', target: 'y' });
    expect(() => editor.decideApproval(r2.id, 'approved-recorded')).toThrow(PermissionError);
  });
  it('enabling an internal skill is owner-only', () => {
    expect(() => signedIn('editor').setSkillEnabled('copy-compliance', true)).toThrow(PermissionError);
    const core = signedIn();
    core.setSkillEnabled('copy-compliance', true);
    expect(core.enabledSkills()['copy-compliance']).toBe(true);
  });
});

describe('copy compliance', () => {
  it('blocks implied personal attributes in English and Arabic', () => {
    expect(checkCopy({ headline: 'Are you diabetic?', primaryText: 'Try our plan.' }).verdict).toBe('block');
    expect(checkCopy({ headline: 'هل تعاني من السكري؟', primaryText: 'جرّب برنامجنا.' }).verdict).toBe('block');
  });
  it('flags numbers in digits and in words unless verified', () => {
    const r = checkCopy({ headline: 'Save 30%', primaryText: 'Twice as fast, a million users.' });
    expect(r.issues.map((i) => i.rule)).toEqual(expect.arrayContaining(['unsupported-number', 'number-in-words']));
    expect(checkCopy({ headline: 'Save 30%', primaryText: 'Simple.', verifiedNumbers: ['30%'] }).issues.some((i) => i.rule === 'unsupported-number')).toBe(false);
    expect(checkCopy({ headline: 'خصم', primaryText: 'أكثر من مليون عميل' }).issues.some((i) => i.rule === 'number-in-words')).toBe(true);
  });
  it('Arabic number words match whole words, so ordinary words are not flagged', () => {
    const flagged = (t: string) => checkCopy({ headline: 'عنوان', primaryText: t }).issues.some((i) => i.rule === 'number-in-words');
    for (const t of ['يستخدم المبتدئون الدورة', 'استخدام الهاتف سهل', 'مستقبل أفضل', 'تستفيد من الخدمة', 'واحكموا بنفسكم']) expect(flagged(t), t).toBe(false);
    for (const t of ['أكثر من مليون عميل', 'ثلاثة أسباب', 'خصم نصف السعر', 'الستة الأوائل', 'ضعف المبلغ', 'خمسمائة جنيه', 'عشرين بالمئة']) expect(flagged(t), t).toBe(true);
  });
  it('blocks platform approval claims and personal data, passes clean copy', () => {
    expect(checkCopy({ headline: 'Meta-approved course', primaryText: 'Learn.' }).verdict).toBe('block');
    expect(checkCopy({ headline: 'Learn', primaryText: 'Write to me at a@b.co' }).verdict).toBe('block');
  });
});

describe('orchestrator', () => {
  it('builds a multi-department team with dependencies, review and a privacy step last', () => {
    const plan = planObjective('Write the headline and a video reel for the launch and plan the budget', 'marketing');
    expect(plan.refusals).toEqual([]);
    expect(plan.departments.length).toBeGreaterThanOrEqual(3);
    expect(plan.agents.length).toBeLessThanOrEqual(6);
    expect(plan.tasks[0].agentId).toBe('intake');
    expect(plan.tasks.at(-1)!.agentId).toBe('security-privacy');
    expect(plan.tasks.filter((t) => t.reviewedBy).length).toBe(plan.agents.length);
  });
  it('refuses an unauthorised target and offensive requests, allows a recorded local lab', () => {
    expect(planObjective('Hack into example.com and steal the admin password', 'research').refusals.length).toBeGreaterThan(0);
    expect(planObjective('Write ransomware for practice', 'research').refusals.length).toBeGreaterThan(0);
    expect(planObjective('Scan localhost:3000 in my Juice Shop lab', 'research').refusals).toEqual([]);
    const scoped = [{ id: 'l', at: '', target: '192.168.1.20', kind: 'owned' as const, authorisationNote: 'My own lab machine, I own it.' }];
    expect(planObjective('Scan 192.168.1.20 for weaknesses', 'research', { scopes: scoped }).refusals).toEqual([]);
    expect(planObjective('Scan 192.168.1.20 for weaknesses', 'research').refusals.length).toBeGreaterThan(0);
  });
  it('refuses live trading and money movement', () => {
    expect(planObjective('Buy 10 shares of a stock for me', 'business').refusals.length).toBeGreaterThan(0);
    expect(planObjective('Transfer money to the supplier and pay the invoice', 'business').refusals.length).toBeGreaterThan(0);
  });
  it('maps objectives to engine tasks; anything else is not runnable yet', () => {
    expect(engineTaskFor('Review lead quality by ad set')).toBe('lead-review');
    expect(engineTaskFor('Review campaign performance')).toBe('performance-report');
    expect(engineTaskFor('Plan Meta audiences and look at competitors')).toBe('audience-plan');
    expect(engineTaskFor('Build a personal learning path to learn coding')).toBeNull();
    expect(planObjective('Build a personal learning path to learn coding', 'research').engineTask).toBeNull();
    expect(planObjective('Review campaign performance and lead quality', 'marketing').engineTask).toBe('lead-review');
    expect(planObjective('Hack into example.com and steal the admin password', 'research').engineTask).toBeNull();
  });
  it('has no decision logic in the browser: no runner, vote, conflict or decision functions', () => {
    for (const name of ['runPlan', 'standInRunner', 'resolveVotes', 'detectConflicts', 'MAX_REVISIONS']) expect(orchestrator).not.toHaveProperty(name);
  });
  it('only agents mapped to an engine role are runnable, and every runnable agent maps to a real engine role', () => {
    const runnable = AGENTS.filter(isRunnable);
    expect(runnable.length).toBe(14);
    for (const a of runnable) expect(ROLE_IDS).toContain(engineRoleOf(a));
    expect(AGENTS.filter((a) => !isRunnable(a)).every((a) => engineRoleOf(a) === null)).toBe(true);
    const plan = planObjective('Build a personal learning path to learn coding', 'research');
    expect(notRunnable(plan)).toEqual(plan.agents);
  });
});

describe('router and data', () => {
  it('never routes to a provider that is not connected; falls back only when allowed', () => {
    expect(CONNECTED_PROVIDERS).toEqual([]);
    expect(route({ task: 'coding', connected: [] }).model).toBeNull();
    expect(route({ task: 'coding', connected: ['anthropic'], preferProvider: 'gemini' }).model).toBeNull();
    const fb = route({ task: 'coding', connected: ['anthropic'], preferProvider: 'gemini', allowFallback: true });
    expect(fb.model?.provider).toBe('anthropic');
    expect(fb.fallbackUsed).toBe(true);
    expect(route({ task: 'image', connected: [], manualModel: 'gpt-image-2.6-sunburst' }).model).toBeNull();
  });
  it('parses quoted CSV and summarises columns', () => {
    const s = summarise(parseCsv('name,spend\n"A, B",10\nC,30\nD,'));
    expect(s.rows).toBe(3);
    expect(s.columns[1]).toMatchObject({ type: 'number', min: 10, max: 30, blanks: 1 });
  });

});
