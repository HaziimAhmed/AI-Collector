// The app's local core: simulated sign-in, projects, permission checks, audit
// log, approval queue, task log, knowledge, conversations and more.
//
// HONEST LIMITS
// - Sign-in is SIMULATED: pick a demo profile, no password. It is not security.
//   Anyone with this browser can open any profile. Real sign-in needs a backend.
// - All data stays in this browser's local storage, on this device only.
// - Approving a request only RECORDS the decision. No external action can run.

import { can, type Action, type ApprovalKind, type UserRole } from './permissions';
import { browserKV, newId, projectKey, Store, userKey, type KV } from './storage';
import { assertValid, textProblems } from './validation';
import type { EvidenceLabel } from '@/api/types';
import { budgetSummary, formatMoney, pickSettings, settingsProblems, type Campaign, type CampaignSettings } from './campaigns';

export const DOMAIN_IDS = ['marketing', 'business', 'creative', 'research'] as const;
export type DomainId = (typeof DOMAIN_IDS)[number];

export interface DemoAccount { id: string; name: string; nameAr: string; role: UserRole }
export const DEMO_ACCOUNTS: DemoAccount[] = [
  { id: 'demo-owner', name: 'Demo owner', nameAr: 'المالك التجريبي', role: 'owner' },
  { id: 'demo-editor', name: 'Demo editor', nameAr: 'المحرر التجريبي', role: 'editor' },
  { id: 'demo-viewer', name: 'Demo viewer', nameAr: 'المشاهد التجريبي', role: 'viewer' },
];

export interface Project { id: string; name: string; description: string; domain: DomainId; createdAt: string; demo: boolean; templateId?: string }
export interface AuditEntry { id: string; at: string; actor: string; action: string; target: string; outcome: 'ok' | 'denied' | 'recorded' | 'refused'; detail?: string }
export interface ApprovalRequest {
  id: string; at: string; kind: ApprovalKind; title: string; target: string; scopes: string[]; requestedBy: string;
  status: 'pending' | 'approved-recorded' | 'rejected'; decidedAt?: string; decidedBy?: string;
}
export interface TaskRecord {
  id: string; at: string; projectId: string; title: string; agents: string[]; dependsOn: string[];
  status: 'planned' | 'simulated-done' | 'blocked' | 'needs-review'; source: string; due?: string;
}
export interface KnowledgeItem {
  id: string; at: string; title: string; kind: 'note' | 'file' | 'link'; content: string;
  source: { by: string; url?: string; checkedOn?: string; fileName?: string }; label: EvidenceLabel;
}
export interface ChatMessage { id: string; at: string; role: 'user' | 'notice' | 'simulated'; text: string; providerId?: string; modelId?: string }
export interface Conversation { id: string; at: string; title: string; providerId: string; modelId: string | null; messages: ChatMessage[] }
export interface LabScope { id: string; at: string; target: string; kind: 'localhost' | 'owned'; authorisationNote: string }
export interface SavedRun { id: string; at: string; objective: string; decision: string; summary: string; departments: string[]; agents: string[] }

export class PermissionError extends Error {
  constructor(public readonly action: Action, public readonly reason: string) {
    super(`Not allowed: ${action} (${reason}).`);
    this.name = 'PermissionError';
  }
}

const nowIso = () => new Date().toISOString();

export class Core {
  readonly store: Store;
  private listeners = new Set<() => void>();
  private version = 0;

  constructor(kv: KV = browserKV()) { this.store = new Store(kv); }

  // ---------- change notification (for React) ----------
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getVersion = () => this.version;
  private emit() { this.version += 1; this.listeners.forEach((fn) => fn()); }

  // ---------- simulated sign-in ----------
  accounts() { return DEMO_ACCOUNTS; }
  session(): { userId: string; projectId: string | null } | null { return this.store.read('session', null); }
  currentUser(): DemoAccount | null {
    const s = this.session();
    return s ? DEMO_ACCOUNTS.find((a) => a.id === s.userId) ?? null : null;
  }
  role(): UserRole | null { return this.currentUser()?.role ?? null; }

  signIn(userId: string) {
    const account = DEMO_ACCOUNTS.find((a) => a.id === userId);
    if (!account) throw new Error('Unknown demo profile.');
    let projects = this.store.read<Project[]>(userKey(userId, 'projects'), []);
    if (!projects.length) {
      projects = [{ id: `demo-${userId}`, name: 'Demo project (simulated)', description: 'Fictional sample data so every screen has something to show.', domain: 'marketing', createdAt: nowIso(), demo: true }];
      this.store.write(userKey(userId, 'projects'), projects);
    }
    this.store.write('session', { userId, projectId: projects[0].id });
    this.syncDemoFlag();
    this.log('auth.sign-in', account.name, 'ok', 'Simulated sign-in (no password, not real security).');
    this.emit();
  }

  signOut() {
    const user = this.currentUser();
    if (user) this.log('auth.sign-out', user.name, 'ok');
    this.store.remove('session');
    this.syncDemoFlag();
    this.emit();
  }

  /** Throws PermissionError (and logs the denial) when the current profile may not do this. */
  require(action: Action, target = '') {
    const verdict = can(this.role(), action);
    if (!verdict.allowed) {
      this.log(action, target, 'denied', verdict.reason);
      this.emit();
      throw new PermissionError(action, verdict.reason);
    }
  }
  check(action: Action) { return can(this.role(), action); }

  private uid() {
    const s = this.session();
    if (!s) throw new PermissionError('project.create', 'not-signed-in');
    return s.userId;
  }

  // ---------- projects (one workspace each; data never mixes) ----------
  projects(): Project[] { const s = this.session(); return s ? this.store.read(userKey(s.userId, 'projects'), []) : []; }
  activeProject(): Project | null {
    const s = this.session();
    return s ? this.projects().find((p) => p.id === s.projectId) ?? null : null;
  }

  createProject(input: { name: string; description?: string; domain: DomainId; templateId?: string }): Project {
    this.require('project.create', input.name);
    assertValid([
      ...textProblems(input.name, 'Project name', { min: 3, max: 80, required: true }),
      ...textProblems(input.description ?? '', 'Description', { max: 500 }),
      ...((DOMAIN_IDS as readonly string[]).includes(input.domain) ? [] : ['Choose a workspace domain.']),
    ]);
    const project: Project = { id: newId('prj'), name: input.name.trim(), description: (input.description ?? '').trim(), domain: input.domain, createdAt: nowIso(), demo: false, templateId: input.templateId };
    const uid = this.uid();
    this.store.write(userKey(uid, 'projects'), [...this.projects(), project]);
    this.log('project.create', project.name, 'ok', `Domain: ${project.domain}. Starts empty: nothing is copied from other projects.`);
    this.setActiveProject(project.id);
    return project;
  }

  setActiveProject(id: string) {
    const s = this.session();
    if (!s || !this.projects().some((p) => p.id === id)) throw new Error('Unknown project.');
    this.store.write('session', { ...s, projectId: id });
    this.syncDemoFlag();
    this.emit();
  }

  deleteProject(id: string) {
    const project = this.projects().find((p) => p.id === id);
    this.require('project.delete', project?.name ?? id);
    if (!project) throw new Error('Unknown project.');
    if (project.demo) throw new Error('The demo project cannot be deleted. Use Settings > Reset local data.');
    const uid = this.uid();
    for (const name of ['tasks', 'knowledge', 'conversations', 'runs', 'copy', 'campaigns']) this.store.remove(projectKey(uid, id, name));
    const rest = this.projects().filter((p) => p.id !== id);
    this.store.write(userKey(uid, 'projects'), rest);
    if (this.session()?.projectId === id) this.store.write('session', { userId: uid, projectId: rest[0]?.id ?? null });
    this.syncDemoFlag();
    this.log('project.delete', project.name, 'ok', 'Local data of this project was removed from this browser.');
    this.emit();
  }

  /** The marketing screens read this to show demo data only inside the demo project. */
  private syncDemoFlag() {
    try { globalThis.localStorage?.setItem('aic.core.v1:activeDemo', this.activeProject()?.demo === false ? '0' : '1'); } catch { /* ignore */ }
  }

  // ---------- project-scoped collections ----------
  private pk(name: string) {
    const s = this.session();
    if (!s?.projectId) throw new Error('Choose a project first.');
    return projectKey(s.userId, s.projectId, name);
  }
  private list<T>(name: string): T[] { try { return this.store.read<T[]>(this.pk(name), []); } catch { return []; } }
  private push<T>(name: string, item: T, max = 500) { this.store.write(this.pk(name), [item, ...this.list<T>(name)].slice(0, max)); }

  tasks(): TaskRecord[] { return this.list('tasks'); }
  addTask(t: Omit<TaskRecord, 'id' | 'at' | 'projectId'>): TaskRecord {
    this.require('task.create', t.title);
    const rec: TaskRecord = { ...t, id: newId('task'), at: nowIso(), projectId: this.session()!.projectId! };
    this.push('tasks', rec);
    this.emit();
    return rec;
  }

  knowledge(): KnowledgeItem[] { return this.list('knowledge'); }
  addKnowledge(input: Omit<KnowledgeItem, 'id' | 'at' | 'source'> & { url?: string; fileName?: string }): KnowledgeItem {
    this.require('knowledge.add', input.title);
    assertValid([
      ...textProblems(input.title, 'Title', { min: 2, max: 120, required: true }),
      ...textProblems(input.content, 'Content', { min: 1, max: 20000, required: true }),
      ...(input.url && !/^https:\/\/[^\s]+$/.test(input.url) ? ['A link must start with https://'] : []),
    ]);
    const user = this.currentUser()!;
    const item: KnowledgeItem = {
      id: newId('kn'), at: nowIso(), title: input.title.trim(), kind: input.kind, content: input.content, label: input.label,
      source: { by: user.name, url: input.url, fileName: input.fileName, checkedOn: input.url ? nowIso().slice(0, 10) : undefined },
    };
    this.push('knowledge', item, 300);
    this.log('knowledge.add', item.title, 'ok', `Kept in this project only (${input.kind}).`);
    this.emit();
    return item;
  }

  conversations(): Conversation[] { return this.list('conversations'); }
  saveConversation(c: Conversation) {
    this.require('chat.send', c.title);
    this.store.write(this.pk('conversations'), [c, ...this.conversations().filter((x) => x.id !== c.id)].slice(0, 100));
    this.emit();
  }

  runs(): SavedRun[] { return this.list('runs'); }
  saveRun(r: Omit<SavedRun, 'id' | 'at'>) { const run = { ...r, id: newId('orc'), at: nowIso() }; this.push('runs', run, 100); this.emit(); return run; }

  copyDrafts<T>(): T[] { return this.list('copy'); }
  saveCopyDraft<T extends object>(d: T) { this.require('copy.save'); const rec = { ...d, id: newId('copy'), at: nowIso(), status: 'draft-needs-owner-approval' }; this.push('copy', rec, 200); this.log('copy.save', 'copy draft', 'ok', 'Saved as a draft. Nothing was published.'); this.emit(); return rec; }

  // ---------- campaigns (per project; budgets typed by the owner, launch locked) ----------
  /** Campaigns of the active project. A pending launch request takes the owner's recorded decision. */
  campaigns(): Campaign[] {
    const approvals = this.approvals();
    return this.list<Campaign>('campaigns').map((c) => {
      if (c.stage !== 'launch-requested' || !c.approvalId) return c;
      const a = approvals.find((x) => x.id === c.approvalId);
      if (a?.status === 'approved-recorded' && a.target === `campaign:${c.id}@v${c.version}`) return { ...c, stage: 'approved-locked', approvedVersion: c.version };
      if (a?.status === 'rejected') return { ...c, stage: 'rejected' };
      return c;
    });
  }
  campaign(id: string) { return this.campaigns().find((c) => c.id === id) ?? null; }

  private saveCampaigns(list: Campaign[]) { this.store.write(this.pk('campaigns'), list); }
  private campaignTextProblems(s: CampaignSettings) {
    return [
      ...textProblems(s.name, 'Campaign name', { min: 3, max: 80, required: true }),
      ...textProblems(s.audience.notes, 'Audience notes', { max: 500 }),
      ...[...s.market.cities, ...s.audience.interests].flatMap((t) => textProblems(t, 'A list item', { max: 60 })),
    ];
  }
  private event(c: Campaign, action: string, detail?: string): Campaign {
    return { ...c, updatedAt: nowIso(), history: [{ at: nowIso(), by: this.currentUser()?.name ?? '?', action, version: c.version, detail }, ...c.history].slice(0, 100) };
  }

  /** A new campaign starts as a draft. A draft may be incomplete; review checks everything. */
  createCampaign(input: CampaignSettings): Campaign {
    const s = pickSettings(input);
    this.require('campaign.edit', s.name);
    assertValid(this.campaignTextProblems(s));
    const base: Campaign = { ...s, id: newId('cmp'), projectId: this.session()!.projectId!, createdAt: nowIso(), updatedAt: nowIso(), version: 1, stage: 'draft', history: [] };
    const c = this.event(base, 'campaign.create', 'Draft created. Nothing was sent to any ad platform.');
    this.saveCampaigns([c, ...this.list<Campaign>('campaigns')]);
    this.log('campaign.create', c.name, 'ok', 'Draft only. Budget typed by the owner.');
    this.emit();
    return c;
  }

  /** Editing is allowed at any time before a real launch. An edit withdraws any review and approval. */
  updateCampaign(id: string, input: CampaignSettings): Campaign {
    const current = this.campaign(id);
    if (!current) throw new Error('Unknown campaign.');
    const s = pickSettings(input);
    this.require('campaign.edit', s.name);
    assertValid(this.campaignTextProblems(s));
    if (current.approvalId) this.withdrawApproval(current.approvalId, 'The campaign was edited after this request.');
    const next = this.event({ ...current, ...s, version: current.version + 1, stage: 'draft', reviewedVersion: undefined, approvalId: undefined, approvedVersion: undefined }, 'campaign.edit',
      current.approvalId ? 'Edited: the earlier launch request was withdrawn. Review again.' : 'Edited.');
    this.saveCampaigns(this.list<Campaign>('campaigns').map((c) => (c.id === id ? next : c)));
    this.log('campaign.edit', next.name, 'ok', `Now version ${next.version}.`);
    this.emit();
    return next;
  }

  private withdrawApproval(approvalId: string, why: string) {
    const uid = this.uid();
    const list = this.approvals().map((a) => (a.id === approvalId && a.status !== 'rejected' ? { ...a, status: 'rejected' as const, decidedAt: nowIso(), decidedBy: `withdrawn: ${why}` } : a));
    this.store.write(userKey(uid, 'approvals'), list);
    this.log('approval.withdraw', approvalId, 'recorded', why);
  }

  /** Freezes the current version for review. Every setting must be valid. */
  submitCampaignForReview(id: string): Campaign {
    const c = this.campaign(id);
    if (!c) throw new Error('Unknown campaign.');
    this.require('campaign.edit', c.name);
    if (!['draft', 'rejected'].includes(c.stage)) throw new Error('Only a draft can be sent to review. Edit it first.');
    assertValid(settingsProblems(c));
    const next = this.event({ ...c, stage: 'in-review', reviewedVersion: c.version }, 'campaign.review', 'Settings checked and frozen for review.');
    this.saveCampaigns(this.list<Campaign>('campaigns').map((x) => (x.id === id ? next : x)));
    this.log('campaign.review', c.name, 'ok', `Version ${c.version} reviewed.`);
    this.emit();
    return next;
  }

  /** Asks the owner to approve this exact version. Approval is recorded only; launch stays locked. */
  requestCampaignLaunch(id: string): Campaign {
    const c = this.campaign(id);
    if (!c) throw new Error('Unknown campaign.');
    this.require('campaign.request-launch', c.name);
    if (c.stage !== 'in-review' || c.reviewedVersion !== c.version) throw new Error('Review the current version before asking for launch approval.');
    const sum = budgetSummary(c.budget);
    const req = this.requestApproval({
      kind: 'publishing', title: `Launch campaign "${c.name}" (version ${c.version})`, target: `campaign:${c.id}@v${c.version}`,
      scopes: ['paid-usage', `platform:${c.platform}`, `daily:${formatMoney(c.budget.dailyMinor, c.budget.currency)}`, `limit:${formatMoney(c.budget.totalCapMinor, c.budget.currency)}`, `max-spend:${formatMoney(sum.maxSpendMinor, c.budget.currency)}`, `dates:${c.budget.startDate}..${c.budget.endDate}`],
    });
    const next = this.event({ ...c, stage: 'launch-requested', approvalId: req.id }, 'campaign.request-launch', 'Waiting for the owner. Nothing was published.');
    this.saveCampaigns(this.list<Campaign>('campaigns').map((x) => (x.id === id ? next : x)));
    this.emit();
    return next;
  }

  /** Always refused in this build: no ad platform is connected and the action needs a backend. */
  launchCampaign(id: string): never {
    const c = this.campaign(id);
    if (!c) throw new Error('Unknown campaign.');
    if (c.stage !== 'approved-locked' || c.approvedVersion !== c.version) {
      this.log('campaign.launch', c.name, 'refused', 'No owner approval for this exact version.');
      this.emit();
      throw new PermissionError('campaign.launch', 'not-approved');
    }
    this.require('campaign.launch', c.name); // throws: needs-backend
    throw new PermissionError('campaign.launch', 'needs-backend');
  }

  deleteCampaign(id: string) {
    const c = this.campaign(id);
    this.require('campaign.delete', c?.name ?? id);
    if (!c) throw new Error('Unknown campaign.');
    if (c.approvalId) this.withdrawApproval(c.approvalId, 'The campaign was deleted.');
    this.saveCampaigns(this.list<Campaign>('campaigns').filter((x) => x.id !== id));
    this.log('campaign.delete', c.name, 'ok', 'Removed from this browser.');
    this.emit();
  }

  // ---------- user-scoped data ----------
  audit(): AuditEntry[] { const s = this.session(); return s ? this.store.read(userKey(s.userId, 'audit'), []) : []; }
  log(action: string, target: string, outcome: AuditEntry['outcome'], detail?: string) {
    const s = this.session();
    if (!s) return;
    const entry: AuditEntry = { id: newId('log'), at: nowIso(), actor: this.currentUser()?.name ?? s.userId, action, target, outcome, detail };
    this.store.write(userKey(s.userId, 'audit'), [entry, ...this.audit()].slice(0, 1000));
  }

  approvals(): ApprovalRequest[] { const s = this.session(); return s ? this.store.read(userKey(s.userId, 'approvals'), []) : []; }
  requestApproval(r: { kind: ApprovalKind; title: string; target: string; scopes?: string[]; requestedBy?: string }): ApprovalRequest {
    this.require('approval.request', r.title);
    const req: ApprovalRequest = { id: newId('apr'), at: nowIso(), kind: r.kind, title: r.title, target: r.target, scopes: r.scopes ?? [], requestedBy: r.requestedBy ?? this.currentUser()!.name, status: 'pending' };
    this.store.write(userKey(this.uid(), 'approvals'), [req, ...this.approvals()]);
    this.log('approval.request', r.title, 'recorded', 'Pending owner decision. Nothing was connected, installed or changed.');
    this.emit();
    return req;
  }
  decideApproval(id: string, decision: 'approved-recorded' | 'rejected') {
    this.require('approval.decide', id);
    const list = this.approvals().map((a) => (a.id === id && a.status === 'pending' ? { ...a, status: decision, decidedAt: nowIso(), decidedBy: this.currentUser()!.name } : a));
    this.store.write(userKey(this.uid(), 'approvals'), list);
    this.log('approval.decide', id, 'recorded', decision === 'approved-recorded' ? 'Decision recorded only. No backend exists, so nothing was executed.' : 'Rejected.');
    this.emit();
  }

  labScopes(): LabScope[] { const s = this.session(); return s ? this.store.read(userKey(s.userId, 'labScopes'), []) : []; }
  addLabScope(scope: Omit<LabScope, 'id' | 'at'>) {
    this.require('lab.scope', scope.target);
    const rec = { ...scope, id: newId('lab'), at: nowIso() };
    this.store.write(userKey(this.uid(), 'labScopes'), [rec, ...this.labScopes()]);
    this.log('lab.scope', scope.target, 'ok', 'Authorised practice target recorded.');
    this.emit();
    return rec;
  }

  enabledSkills(): Record<string, boolean> { const s = this.session(); return s ? this.store.read(userKey(s.userId, 'skills'), {}) : {}; }
  setSkillEnabled(id: string, on: boolean) {
    this.require('skill.toggle', id);
    this.store.write(userKey(this.uid(), 'skills'), { ...this.enabledSkills(), [id]: on });
    this.log('skill.toggle', id, 'ok', on ? 'Enabled by the owner profile (simulated sign-in).' : 'Disabled.');
    this.emit();
  }

  getUserData<T>(name: string, fallback: T): T { const s = this.session(); return s ? this.store.read(userKey(s.userId, name), fallback) : fallback; }
  setUserData<T>(name: string, value: T) { this.store.write(userKey(this.uid(), name), value); this.emit(); }

  /** Removes every local record of this app version from this browser. */
  resetAll() { this.store.clearAll(); this.syncDemoFlag(); this.emit(); }
}
