// Fixes found in the 2026-12-12 browser check and real-data preparation.
import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api/client';
import { EngineApi } from '@/api/bridge/engineApi';
import { getActiveProject, setActiveProject } from '@/api/bridge/activeProject';
import type { BridgeClient } from '@/api/bridge/bridgeClient';
import { adSetsInLeads, leadSpendByAdSet } from '@/pages/EngineAnalysis';

const PROJECT = '11111111-2222-3333-4444-555555555555';

describe('a remembered engine project that is not in this store', () => {
  it('is forgotten and the screen asks for a project instead of showing a bridge error', async () => {
    setActiveProject(PROJECT);
    const fake = {
      listItems: async () => { throw new ApiError('The bridge refused the input: unknown project', 'invalid-input'); },
      listProjects: async () => ({ data: [], live: false, stage: 1, engineCommit: 'x' }),
    } as unknown as BridgeClient;
    await expect(new EngineApi('http://127.0.0.1:8787', fake).getDashboard()).rejects.toMatchObject({ code: 'not-found' });
    expect(getActiveProject()).toBeNull();
  });

  it('is kept when the project exists and the refusal had another reason', async () => {
    setActiveProject(PROJECT);
    const fake = {
      listItems: async () => { throw new ApiError('The bridge refused the input: other', 'invalid-input'); },
      listProjects: async () => ({ data: [{ id: PROJECT, name: 'p' }], live: false, stage: 1, engineCommit: 'x' }),
    } as unknown as BridgeClient;
    await expect(new EngineApi('http://127.0.0.1:8787', fake).getDashboard()).rejects.toMatchObject({ code: 'invalid-input' });
    expect(getActiveProject()).toBe(PROJECT);
    setActiveProject(null);
  });
});

describe('cost per qualified lead uses the spend from the ads analysis', () => {
  const row = (adset: string, kind: string, spend: number | null) => ({
    campaign: 'c', adset, kind, spend, results: 1, impressions: 1, clicks: 1, reach: 1, suggestion: { action: 'none', reason: 'noTarget' }, warnings: [],
  });
  it('adds lead spend per ad set, only for ad sets that are in the leads file', () => {
    const rows = [row('Broad', 'lead', 100), row('Broad', 'lead', 50.555), row('WA', 'whatsapp', 90), row('Other', 'lead', 30), row('Broad', 'lead', null)];
    expect(leadSpendByAdSet(rows, new Set(['Broad', 'WA']))).toEqual([{ adSet: 'Broad', amount: 150.56 }]);
  });
  it('reads the adSet column of a leads file', () => {
    const csv = '﻿id,adSet,receivedAt,outcome,budgetFit,timeline\r\nL-1,Broad,2026-11-01,won,yes,now\r\nL-2,"Lookalike 1%",2026-11-01,lost,no,later\r\n';
    expect([...adSetsInLeads(csv)].sort()).toEqual(['Broad', 'Lookalike 1%']);
    expect(adSetsInLeads('a,b\r\n1,2').size).toBe(0);
  });
});
