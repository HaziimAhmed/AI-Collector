// Campaign workflow: per-campaign budgets typed by the owner, separate stages,
// edits withdraw approvals, and launch stays locked.
import { describe, expect, it } from 'vitest';
import { Core, PermissionError } from '@/core/core';
import { MemoryKV } from '@/core/storage';
import { ValidationError } from '@/core/validation';
import { budgetSummary, daysBetween, emptySettings, formatMoney, parseMoney, readiness, settingsProblems, type CampaignSettings } from '@/core/campaigns';
import { ACTIONS } from '@/core/permissions';

const future = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

function settings(over: Partial<CampaignSettings['budget']> = {}, name = 'Spring leads test'): CampaignSettings {
  const s = emptySettings();
  return {
    ...s, name, market: { countries: ['EG'], cities: ['Cairo'], languages: ['ar'] },
    audience: { ...s.audience, interests: ['real estate'] },
    budget: { currency: 'EGP', dailyMinor: parseMoney('250'), totalCapMinor: parseMoney('5000'), startDate: future(2), endDate: future(31), ...over },
  };
}

function signedIn(role: 'owner' | 'editor' | 'viewer' = 'owner', kv = new MemoryKV()) {
  const core = new Core(kv);
  core.signIn(`demo-${role}`);
  return core;
}

describe('campaign money and dates', () => {
  it('parses typed money into whole minor units and refuses anything else', () => {
    expect(parseMoney('1500')).toBe(150000);
    expect(parseMoney('1,500.5')).toBe(150050);
    expect(parseMoney('0.07')).toBe(7);
    for (const bad of ['', 'abc', '-5', '1.234', '1e3']) expect(parseMoney(bad)).toBeNaN();
    expect(formatMoney(150050, 'EGP')).toBe('1,500.50 EGP');
  });

  it('counts both the first and last day', () => {
    expect(daysBetween('2027-01-01', '2027-01-01')).toBe(1);
    expect(daysBetween('2027-01-01', '2027-01-31')).toBe(31);
  });

  it('never plans more than the total limit and says when the limit stops spending early', () => {
    const b = { currency: 'EGP' as const, dailyMinor: 25000, totalCapMinor: 500000, startDate: '2027-01-01', endDate: '2027-01-30' };
    const s = budgetSummary(b);
    expect(s.days).toBe(30);
    expect(s.scheduledMinor).toBe(750000);
    expect(s.maxSpendMinor).toBe(500000);
    expect(s.capBinds).toBe(true);
    expect(s.daysCovered).toBe(20);
    expect(budgetSummary({ ...b, totalCapMinor: 900000 }).capBinds).toBe(false);
  });

  it('has no budget default: an empty form is not valid until the owner types numbers', () => {
    const e = emptySettings();
    expect(e.budget.dailyMinor).toBe(0);
    expect(e.budget.totalCapMinor).toBe(0);
    const p = settingsProblems({ ...e, name: 'Test name', market: { countries: ['EG'], cities: [], languages: [] } });
    expect(p).toContain('Enter a daily budget above zero.');
    expect(p).toContain('Enter a total spending limit above zero.');
  });

  it('catches impossible budgets and dates', () => {
    expect(settingsProblems(settings({ totalCapMinor: 100 }))).toContain('The total spending limit must cover at least one day of the daily budget.');
    expect(settingsProblems(settings({ dailyMinor: 1_000_000_00 + 1 }))).toContain('The daily budget looks too large. Check for extra zeros.');
    expect(settingsProblems(settings({ startDate: future(10), endDate: future(5) }))).toContain('The end date must be on or after the start date.');
    expect(settingsProblems(settings({ startDate: '2020-01-01', endDate: '2020-01-05' }))).toContain('The start date is in the past.');
    expect(settingsProblems(settings({ dailyMinor: 2.5 }))).toContain('Enter a daily budget above zero.');
    expect(settingsProblems(settings())).toEqual([]);
  });
});

describe('campaign stages', () => {
  it('each campaign keeps its own budget', () => {
    const core = signedIn();
    const a = core.createCampaign(settings({ dailyMinor: 10000 }, 'Campaign A'));
    const b = core.createCampaign(settings({ dailyMinor: 99900 }, 'Campaign B'));
    expect(core.campaign(a.id)!.budget.dailyMinor).toBe(10000);
    expect(core.campaign(b.id)!.budget.dailyMinor).toBe(99900);
  });

  it('create, review, request, owner approves, and launch is still refused', () => {
    const core = signedIn();
    const c = core.createCampaign(settings());
    expect(c.stage).toBe('draft');
    expect(() => core.requestCampaignLaunch(c.id)).toThrow(/Review the current version/);
    core.submitCampaignForReview(c.id);
    const req = core.requestCampaignLaunch(c.id);
    expect(req.stage).toBe('launch-requested');
    const approval = core.approvals().find((x) => x.id === req.approvalId)!;
    expect(approval.target).toBe(`campaign:${c.id}@v1`);
    expect(approval.scopes).toEqual(expect.arrayContaining(['paid-usage', 'daily:250.00 EGP', 'limit:5,000.00 EGP', 'max-spend:5,000.00 EGP']));
    core.decideApproval(approval.id, 'approved-recorded');
    const approved = core.campaign(c.id)!;
    expect(approved.stage).toBe('approved-locked');
    expect(readiness(approved).find((r) => r.id === 'approved')!.ok).toBe(true);
    expect(readiness(approved).find((r) => r.id === 'platform')!.ok).toBe(false);
    expect(() => core.launchCampaign(c.id)).toThrow(PermissionError);
    expect(core.audit().some((e) => e.action === 'campaign.launch' && e.outcome === 'denied')).toBe(true);
  });

  it('an edit after approval withdraws it and the old approval cannot launch the new version', () => {
    const core = signedIn();
    const c = core.createCampaign(settings());
    core.submitCampaignForReview(c.id);
    const req = core.requestCampaignLaunch(c.id);
    core.decideApproval(req.approvalId!, 'approved-recorded');
    const edited = core.updateCampaign(c.id, settings({ dailyMinor: parseMoney('300') }));
    expect(edited.version).toBe(2);
    expect(edited.stage).toBe('draft');
    expect(edited.approvalId).toBeUndefined();
    expect(core.approvals().find((a) => a.id === req.approvalId)!.status).toBe('rejected');
    expect(() => core.launchCampaign(c.id)).toThrow(/not-approved/);
  });

  it('an edit while waiting withdraws the request; a rejected campaign can be edited and reviewed again', () => {
    const core = signedIn();
    const c = core.createCampaign(settings());
    core.submitCampaignForReview(c.id);
    const req = core.requestCampaignLaunch(c.id);
    core.decideApproval(req.approvalId!, 'rejected');
    expect(core.campaign(c.id)!.stage).toBe('rejected');
    core.submitCampaignForReview(c.id);
    expect(core.campaign(c.id)!.stage).toBe('in-review');
    const req2 = core.requestCampaignLaunch(c.id);
    core.updateCampaign(c.id, settings());
    expect(core.approvals().find((a) => a.id === req2.approvalId)!.status).toBe('rejected');
  });

  it('review refuses invalid settings; drafts can be incomplete', () => {
    const core = signedIn();
    const c = core.createCampaign({ ...emptySettings(), name: 'Rough idea' });
    expect(() => core.submitCampaignForReview(c.id)).toThrow(ValidationError);
  });

  it('refuses personal data and keys in campaign text', () => {
    const core = signedIn();
    expect(() => core.createCampaign({ ...settings(), name: 'Call 01012345678' })).toThrow(ValidationError);
    expect(() => core.createCampaign({ ...settings(), audience: { ...settings().audience, notes: 'key sk-abcdefghijklmnop' } })).toThrow(ValidationError);
  });

  it('extra fields cannot set the stage or version', () => {
    const core = signedIn();
    const c = core.createCampaign({ ...settings(), stage: 'approved-locked', version: 9 } as unknown as CampaignSettings);
    expect(c.stage).toBe('draft');
    expect(c.version).toBe(1);
  });

  it('roles: viewers cannot edit, editors cannot delete or approve, nobody can launch', () => {
    const kv = new MemoryKV();
    const editor = signedIn('editor', kv);
    const c = editor.createCampaign(settings());
    expect(() => editor.deleteCampaign(c.id)).toThrow(PermissionError);
    const viewer = signedIn('viewer');
    expect(() => viewer.createCampaign(settings())).toThrow(PermissionError);
    expect(ACTIONS['campaign.launch'].level).toBe('publish-deploy');
  });

  it('campaigns survive a reload and stay inside their project', () => {
    const kv = new MemoryKV();
    const core = signedIn('owner', kv);
    const c = core.createCampaign(settings());
    const again = new Core(kv);
    expect(again.campaign(c.id)!.name).toBe('Spring leads test');
    again.createProject({ name: 'Second project', domain: 'marketing' });
    expect(again.campaigns()).toEqual([]);
  });

  it('deleting a project removes its campaigns', () => {
    const kv = new MemoryKV();
    const core = signedIn('owner', kv);
    const p = core.createProject({ name: 'Temp project', domain: 'marketing' });
    core.createCampaign(settings());
    core.deleteProject(p.id);
    expect(kv.keys().some((k) => k.includes(p.id) && k.endsWith('campaigns'))).toBe(false);
  });
});
