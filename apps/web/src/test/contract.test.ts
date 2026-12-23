import { describe, expect, it } from 'vitest';
import { MockApi } from '@/api/mock/mockClient';
import { AGENT_DEFS, ROLES, planTask } from '@/api/registry';
import { EVIDENCE_LABELS, ROLE_IDS } from '@/api/types';
import { ApiError } from '@/api/client';
import { countLabels } from '@/api/mock/mockClient';

const api = new MockApi(() => 'normal');

describe('mock API keeps the engine rules', () => {
  it('marks every answer as simulated', async () => {
    const results = await Promise.all([
      api.getSystemStatus(), api.getDashboard(), api.getLatestResearch(), api.proposeAudienceTests({ targetCost: 60 }),
      api.getCompetitorAnalysis(), api.getLeadQuality(), api.getAdsPerformance(7), api.getRecommendations(),
      api.listAgents(), api.simulateTask('audience-plan'), api.listSkills(), api.listRuns(), api.listUsers(),
    ]);
    for (const r of results) {
      expect(r.simulated).toBe(true);
      expect(r.source).toBe('mock');
    }
  });

  it('shows the twelve agents, each mapped to a real registry role, with every permission OFF', async () => {
    const { data: agents } = await api.listAgents();
    expect(agents).toHaveLength(12);
    expect(agents.map((a) => a.id)).toEqual([
      'chief-orchestrator', 'market-research', 'meta-audience', 'competitor-analysis', 'lead-intelligence', 'campaign-strategy',
      'campaign-planner', 'copywriter', 'data-analyst', 'quality-assurance', 'security-privacy', 'verification',
    ]);
    for (const a of agents) {
      expect(ROLE_IDS).toContain(a.roleId);
      expect(a.role.permissions).toEqual({ web: false, spend: false, publish: false, external: false });
      expect(['idle-simulated', 'offline-code', 'not-connected']).toContain(a.state);
    }
    expect(agents.find((a) => a.id === 'campaign-planner')).toMatchObject({ roleId: 'campaign-strategy', mapping: 'also' });
    expect(agents.find((a) => a.id === 'verification')).toMatchObject({ roleId: 'qa', mapping: 'also' });
    expect(AGENT_DEFS.every((d) => ROLES[d.roleId])).toBe(true);
  });

  it('never runs a task live or publishes it', async () => {
    for (const task of ['audience-plan', 'lead-review', 'performance-report'] as const) {
      const { data } = await api.simulateTask(task);
      expect(data.live).toBe(false);
      expect(data.published).toBe(false);
      expect(data.decision).not.toBe('approved');
    }
  });

  it('uses only the four engine labels and keeps every Meta option unverified', async () => {
    const { data: doc } = await api.getLatestResearch();
    expect(doc).not.toBeNull();
    const counts = countLabels(doc);
    expect(Object.keys(counts)).toEqual([...EVIDENCE_LABELS]);
    for (const o of doc!.metaTargetingOptions) {
      expect(o.status).toBe('to-verify-in-ads-manager');
      expect(o.label).toBe('Unverified Assumption');
    }
    // A Verified Fact, Platform-Verified Option or Research-Based Inference needs a source.
    const all = [...doc!.marketOverview.findings, ...doc!.segments, ...doc!.painPoints, ...doc!.motivations, ...doc!.interestsBehaviours];
    for (const f of all) if (f.label !== 'Unverified Assumption') expect(f.sourceIds.length).toBeGreaterThan(0);
    for (const t of doc!.testingRecommendations) {
      expect(t.label).toBe('Unverified Assumption');
      expect(t.requiresOwnerApproval).toBe(true);
    }
  });

  it('keeps plans as proposals and advice as advice', async () => {
    const { data: plan } = await api.proposeAudienceTests({ targetCost: 60, maxAdSets: 4 });
    for (const a of plan.adSets) {
      expect(a.status).toBe('proposal');
      expect(a.ownerApproval).toBeNull();
      expect(a.readyToBuild).toBe(false);
    }
    const { data: recs } = await api.getRecommendations();
    expect(recs.recommendations.length).toBeGreaterThan(0);
    for (const r of recs.recommendations) {
      expect(r).toMatchObject({ isAdvice: true, requiresOwnerApproval: true, ownerApproval: null, label: 'Unverified Assumption' });
    }
  });

  it('refuses personal data in a research brief', async () => {
    const bad = { product: 'x', objective: 'y', market: 'z', geography: ['Egypt'], context: 'call me on +20 100 000 0000' };
    await expect(api.runResearch(bad)).rejects.toBeInstanceOf(ApiError);
  });

  it('orders the audience-plan task like the engine planner', () => {
    expect(planTask('audience-plan')).toEqual(['intake', 'market-research', 'competitor-analysis', 'meta-audience',
      'campaign-strategy', 'challenge', 'copywriter', 'qa', 'reporting']);
  });

  it('shows the empty and error demo states', async () => {
    await expect(new MockApi(() => 'error').getDashboard()).rejects.toBeInstanceOf(ApiError);
    const empty = await new MockApi(() => 'empty').listRuns();
    expect(empty.data).toEqual([]);
  });
});
