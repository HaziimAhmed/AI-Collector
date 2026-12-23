// Boundary tests: nothing can be labelled Live unless all three conditions hold,
// demo data is always labelled demo, and engine mode never falls back to demo data.
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { classifyResult, assertContract } from '@/api/labels';
import { EngineApi } from '@/api/bridge/engineApi';
import { setActiveProject } from '@/api/bridge/activeProject';
import { SAMPLES } from '@/api/engine-samples';
import { HEADERS, fakeBridge } from './bridge-fixtures';
import { MockApi } from '@/api/mock/mockClient';
import { createApi } from '@/api';
import { ApiError } from '@/api/client';
import { ResultBadge, SimulatedBadge } from '@/components/common/Simulated';
import { I18nProvider } from '@/lib/i18n';
import { TooltipProvider } from '@/components/ui/tooltip';

afterEach(() => vi.unstubAllGlobals());

describe('honest result labels', () => {
  it('Live needs the live header, live: true in the result AND an approved stage of 2+', () => {
    const all = { source: 'engine' as const, liveHeader: true, bodyLive: true, approvedStage: 2 };
    expect(classifyResult(all)).toBe('live');
    expect(classifyResult({ ...all, liveHeader: false })).toBe('engine-placeholder');
    expect(classifyResult({ ...all, bodyLive: false })).toBe('engine-placeholder');
    expect(classifyResult({ ...all, approvedStage: 1 })).toBe('engine-placeholder');
    expect(classifyResult({ ...all, approvedStage: null })).toBe('engine-placeholder');
    expect(classifyResult({ ...all, source: 'mock' })).toBe('demo');
  });

  it('app-built data is labelled demo; saved engine samples are engine-placeholder; never Live', async () => {
    const api = new MockApi(() => 'normal');
    await expect(api.proposeAudienceTests({ targetCost: 37.5 })).rejects.toMatchObject({ code: 'not-offered' }); // the app never builds plans itself
    const input = { product: 'p', objective: 'o', market: 'm', geography: ['EG'] };
    for (const r of [await api.getDashboard(), await api.getAdsPerformance(30), await api.runResearch(input)]) {
      expect(r).toMatchObject({ kind: 'demo', simulated: true, source: 'mock' });
      expect(r.meta).toMatchObject({ live: false, approvedStage: null, engineSample: false });
    }
    for (const r of [await api.simulateTask('audience-plan'), await api.getLatestResearch(), await api.getRecommendations(), await api.proposeAudienceTests({ targetCost: 60 })]) {
      expect(r).toMatchObject({ kind: 'engine-placeholder', simulated: true, source: 'mock' });
      expect(r.meta).toMatchObject({ live: false, approvedStage: null, engineSample: true });
    }
  });

  it('a saved engine sample can never be Live, whatever else is claimed', () => {
    expect(classifyResult({ source: 'mock', engineSample: true, liveHeader: true, bodyLive: true, approvedStage: 5 })).toBe('engine-placeholder');
    expect(classifyResult({ source: 'mock', engineSample: false, liveHeader: true, bodyLive: true, approvedStage: 5 })).toBe('demo');
  });

  it('an engine answer (live: false) stays an engine placeholder output, whatever the stage', async () => {
    fakeBridge({ '/orchestrator/simulate': () => new Response(JSON.stringify({ engineFunction: 'orchestrator.run', live: false, result: SAMPLES.orchestration['audience-plan'].data }), { status: 200, headers: { ...HEADERS, 'x-ai-collector-stage': '5' } }) });
    const r = await new EngineApi('http://127.0.0.1:8787').simulateTask('audience-plan');
    expect(r).toMatchObject({ kind: 'engine-placeholder', simulated: true, source: 'engine' });
    expect(r.meta).toMatchObject({ approvedStage: 5, live: false });
  });

  it('a bridge answer with a live header is refused, not shown', async () => {
    fakeBridge({ '/orchestrator/simulate': () => new Response(JSON.stringify({ engineFunction: 'x', live: false, result: SAMPLES.orchestration['lead-review'].data }), { status: 200, headers: { ...HEADERS, 'x-ai-collector-live': 'true' } }) });
    await expect(new EngineApi('http://127.0.0.1:8787').simulateTask('lead-review')).rejects.toBeInstanceOf(ApiError);
  });
});

const PID = '11111111-1111-4111-8111-111111111111';
const items = (list: unknown[]) => () => new Response(JSON.stringify({ items: list }), { status: 200, headers: HEADERS });
const item = (result: unknown, i = 0) => ({ id: `it-${i}`, kind: 'report', title: `Invented ${i}`, type: (result as { type: string }).type, createdAt: '2026-12-12T00:00:00.000Z', result });

describe('engine format versions', () => {
  afterEach(() => setActiveProject(null));
  it('refuses a different version or an unknown engine format', async () => {
    expect(() => assertContract({ type: 'ai-collector-audience-research', version: 2 })).toThrow(ApiError);
    expect(() => assertContract({ type: 'ai-collector-something-new', version: 1 })).toThrow(/Unknown engine format/);
    setActiveProject(PID);
    fakeBridge({ '/projects/items': items([item({ ...SAMPLES.leadQuality.data, version: 2 })]) });
    await expect(new EngineApi('http://127.0.0.1:8787').getLeadQuality()).rejects.toMatchObject({ code: 'version-mismatch' });
  });

  it('a saved item of the right format is shown as engine output', async () => {
    setActiveProject(PID);
    fakeBridge({ '/projects/items': items([item(SAMPLES.competitors.data), item(SAMPLES.leadQuality.data, 1)]) });
    const r = await new EngineApi('http://127.0.0.1:8787').getLeadQuality();
    expect(r.data).toEqual(SAMPLES.leadQuality.data);
    expect(r.kind).toBe('engine-placeholder');
  });

  it('a locked stage is reported as locked, with no data', async () => {
    fakeBridge({ '/research': () => new Response(JSON.stringify({ error: { code: 'locked', message: 'Stage 2 is locked.' } }), { status: 423, headers: HEADERS }) });
    await expect(new EngineApi('http://127.0.0.1:8787').runResearch({ product: 'p', objective: 'o', market: 'm', geography: ['EG'] })).rejects.toMatchObject({ code: 'locked' });
  });
});

describe('no silent fallback to demo data', () => {
  afterEach(() => setActiveProject(null));
  it('an unreachable bridge is "not connected", never demo data', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('connection refused'); }));
    await expect(new EngineApi('http://127.0.0.1:8787').getSystemStatus()).rejects.toMatchObject({ code: 'not-connected' });
    setActiveProject(PID);
    await expect(new EngineApi('http://127.0.0.1:8787').getCompetitorAnalysis()).rejects.toMatchObject({ code: 'not-connected' });
  });

  it('engine mode with no project chosen says so for every saved-data screen, without a request and without demo data', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const api = new EngineApi('http://127.0.0.1:8787');
    for (const call of [api.getDashboard(), api.getLatestResearch(), api.getCompetitorAnalysis(), api.getLeadQuality(), api.getAdsPerformance(30), api.getRecommendations(), api.listRuns(), api.proposeAudienceTests({ targetCost: 60 })]) {
      await expect(call).rejects.toMatchObject({ code: 'not-found', message: expect.stringContaining('No demo data') });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('engine mode with an empty project says "nothing saved yet" (never demo data)', async () => {
    setActiveProject(PID);
    fakeBridge({ '/projects/items': items([]) });
    const api = new EngineApi('http://127.0.0.1:8787');
    for (const call of [api.getCompetitorAnalysis(), api.getLeadQuality(), api.getAdsPerformance(30), api.getRecommendations(), api.proposeAudienceTests({})]) {
      await expect(call).rejects.toMatchObject({ code: 'not-found', message: expect.stringContaining('Nothing saved yet') });
    }
    expect((await api.listRuns()).data).toEqual([]);
    await expect(api.listUsers()).rejects.toMatchObject({ code: 'not-offered' });
  });

  it('engine mode with a missing or non-local address refuses every call', async () => {
    for (const url of [undefined, '', 'http://example.com', 'https://127.0.0.1:8787']) {
      const api = createApi('http', url);
      expect(api).not.toBeInstanceOf(MockApi);
      await expect(api.getDashboard()).rejects.toMatchObject({ code: 'not-connected' });
      await expect(api.listAgents()).rejects.toMatchObject({ code: 'not-connected' });
    }
  });

  it('demo mode still uses the demo client; engine mode uses the one bridge client', () => {
    expect(createApi('mock')).toBeInstanceOf(MockApi);
    expect(createApi('http', 'http://localhost:8787')).toBeInstanceOf(EngineApi);
  });
});

describe('labels on screen', () => {
  const wrap = (ui: React.ReactNode) => render(<I18nProvider initial="en"><TooltipProvider>{ui}</TooltipProvider></I18nProvider>);

  it('shows the three labels with their exact words', () => {
    wrap(<><ResultBadge kind="demo" /><ResultBadge kind="engine-placeholder" /><ResultBadge kind="live" /></>);
    expect(screen.getByTestId('simulated-badge')).toHaveTextContent('Simulated · demo data');
    expect(screen.getByTestId('result-badge-engine-placeholder')).toHaveTextContent('Engine output · placeholder agents');
    expect(screen.getByTestId('result-badge-live')).toHaveTextContent('Live');
  });

  it('the default label in demo mode is demo, never Live', () => {
    wrap(<SimulatedBadge />);
    expect(screen.getByTestId('simulated-badge')).toHaveAttribute('data-kind', 'demo');
    expect(screen.queryByTestId('result-badge-live')).toBeNull();
  });
});
