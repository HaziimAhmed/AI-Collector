import { existsSync } from 'node:fs';
import { join } from 'node:path';
// Step 3D: the Engine analysis workflow and the engine orchestrator run, with a
// fake bridge whose answers are saved engine outputs (shape checks included).
// The real bridge is covered by bridge-3d.test.ts and bridge-integration.test.ts.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes, Providers, makeQueryClient } from '@/App';
import { Core } from '@/core/core';
import { MemoryKV } from '@/core/storage';
import { SAMPLES } from '@/api/engine-samples';
import { HEADERS, fakeBridge } from './bridge-fixtures';

const opts = { timeout: 15000 };
function renderAt(path: string) {
  const core = new Core(new MemoryKV());
  core.signIn('demo-owner');
  return render(
    <Providers client={makeQueryClient()} locale="en" core={core}>
      <MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>
    </Providers>,
  );
}
beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

const ok = (engineFunction: string, result: unknown) => () => new Response(JSON.stringify({ engineFunction, live: false, result }), { status: 200, headers: HEADERS });
const PERF = {
  type: 'ai-collector-app-performance-view', version: 1, currency: 'EGP', targetCost: 40,
  totals: { spend: 800 }, byKind: [{ kind: 'lead', results: 12 }],
  rows: [
    { campaign: 'Invented launch', adset: 'Set A - interest', spend: 300, results: 12, impressions: 20000, clicks: 300, reach: 9000, cpr: 25, suggestion: { action: 'keep', reason: 'onTarget' }, warnings: [] },
    { campaign: 'Invented launch', adset: 'Set B - broad', spend: 500, results: 0, impressions: 30000, clicks: 150, reach: 10000, cpr: null, suggestion: { action: 'stop', reason: 'noResults' }, warnings: ['lowClickRate'] },
  ],
};
const ROUTES = {
  '/analyze/performance': ok('ads/report+metrics+rules', PERF),
  '/analyze/leads': ok('analyzeLeadQuality', SAMPLES.leadQuality.data),
  '/recommend': ok('buildRecommendations', SAMPLES.recommendations.data),
  '/report': ok('buildReport', Object.values(SAMPLES.reports)[0].data),
  '/orchestrator/simulate': ok('orchestrator.run', { ...SAMPLES.orchestration['lead-review'].data, inputs: 'fixed invented brief (owner decision Q6)', outputTypes: {} }),
};
const sentTo = (f: ReturnType<typeof fakeBridge>, path: string) => f.mock.calls.filter(([url]) => new URL(String(url)).pathname === path).map(([, init]) => JSON.parse(String((init as RequestInit).body)));

describe('Engine analysis page', () => {
  it('runs the whole workflow on the owner\'s files: performance → leads → recommendations → report', async () => {
    const f = fakeBridge(ROUTES);
    renderAt('/analysis');
    expect(await screen.findByRole('heading', { level: 1, name: 'Engine analysis' }, opts)).toBeInTheDocument();
    await screen.findByTestId('step-performance', {}, opts);
    const storedBefore = JSON.stringify({ ...localStorage });
    const perf = await screen.findByTestId('step-performance', {}, opts);
    fireEvent.click(within(perf).getByRole('button', { name: 'Load invented example' }));
    fireEvent.change(within(perf).getByLabelText(/Target cost/), { target: { value: '40' } });
    fireEvent.click(within(perf).getByRole('button', { name: 'Analyse with the engine' }));
    const perfResult = await screen.findByTestId('performance-result', {}, opts);
    expect(perfResult).toHaveTextContent('12 lead');
    expect(within(perfResult).getAllByTestId('perf-action').map((b) => b.textContent)).toEqual(['keep', 'stop']);
    expect(sentTo(f, '/analyze/performance')[0]).toMatchObject({ targetCost: 40, csv: expect.stringContaining('Ad set name') });

    const leads = screen.getByTestId('step-leads');
    fireEvent.click(within(leads).getByRole('button', { name: 'Load invented example' }));
    fireEvent.click(within(leads).getByRole('button', { name: 'Analyse with the engine' }));
    const leadsResult = await screen.findByTestId('leads-result', {}, opts);
    expect(leadsResult).toHaveTextContent(String(SAMPLES.leadQuality.data.overall.total));
    expect(sentTo(f, '/analyze/leads')[0].csv.split('\n')[0]).toBe('id,adSet,receivedAt,outcome,budgetFit,timeline');

    const report = screen.getByTestId('step-report');
    fireEvent.click(within(report).getByRole('button', { name: 'Build recommendations' }));
    const recs = await screen.findByTestId('recs-result', {}, opts);
    expect(recs).toHaveTextContent('Advice is not approval');
    const recBody = sentTo(f, '/recommend')[0];
    expect(recBody.adRows).toHaveLength(2);
    expect(recBody.adRows[0]).not.toHaveProperty('suggestion'); // the engine recomputes; the app sends only the rows
    expect(recBody.leadQuality.type).toBe('ai-collector-lead-quality');
    expect(recBody.targetCost).toBe(40);

    fireEvent.click(within(report).getByRole('button', { name: 'Build report' }));
    expect(await screen.findByTestId('report-result', {}, opts)).toHaveTextContent('#');
    expect(sentTo(f, '/report')[0].parts).toMatchObject({ leadQuality: { type: 'ai-collector-lead-quality' }, recommendations: { type: 'ai-collector-campaign-recommendations' } });
    expect(within(report).getByRole('button', { name: /Download report/ })).toBeInTheDocument();
    const stored = JSON.stringify({ ...localStorage });
    expect(stored).toBe(storedBefore); // nothing the owner loaded is saved
    expect(stored).not.toContain('Set A');
    expect(stored).not.toContain('L-0001');
  });

  it('offers the two example files with invented data, and the files are really there', async () => {
    fakeBridge();
    renderAt('/analysis');
    const box = await screen.findByTestId('template-links', {}, opts);
    const hrefs = within(box).getAllByRole('link').map((l) => l.getAttribute('href'));
    expect(hrefs).toEqual(['/templates/ads-manager-template.csv', '/templates/leads-template.csv']);
    for (const h of hrefs) expect(existsSync(join(process.cwd(), 'public', h!))).toBe(true);
  });

  it('says plainly that the engine cannot recognise a person\'s name', async () => {
    fakeBridge();
    renderAt('/analysis');
    expect(await screen.findByText(/cannot recognise a person's name/, {}, opts)).toBeInTheDocument();
  });

  it('shows the engine\'s own reasons when it refuses a file', async () => {
    fakeBridge({ '/analyze/leads': () => new Response(JSON.stringify({ error: { code: 'invalid-input', message: 'The engine refused the input.', details: ['input.leads[0].id: must be an opaque code'] } }), { status: 400, headers: HEADERS }) });
    renderAt('/analysis');
    const leads = await screen.findByTestId('step-leads', {}, opts);
    fireEvent.change(within(leads).getByLabelText(/Lead outcomes CSV/), { target: { value: 'id,adSet,receivedAt,outcome\nAhmed,x,2026-01-01T00:00:00Z,won' } });
    fireEvent.click(within(leads).getByRole('button', { name: 'Analyse with the engine' }));
    const alert = await within(leads).findByRole('alert', {}, opts);
    expect(alert).toHaveTextContent('The engine refused the input.');
    expect(alert).toHaveTextContent('must be an opaque code');
    expect(screen.queryByTestId('leads-result')).toBeNull();
  });

  it('refuses a file over the bridge limit before sending anything', async () => {
    const f = fakeBridge(ROUTES);
    renderAt('/analysis');
    const perf = await screen.findByTestId('step-performance', {}, opts);
    fireEvent.change(within(perf).getByLabelText('Ads Manager CSV export'), { target: { value: 'x'.repeat(1024 * 1024 + 10) } });
    fireEvent.click(within(perf).getByRole('button', { name: 'Analyse with the engine' }));
    expect(await within(perf).findByRole('alert', {}, opts)).toHaveTextContent('Nothing was sent');
    expect(sentTo(f, '/analyze/performance')).toHaveLength(0);
  });

  it('a bridge that is not running: no workflow, no demo data in its place', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    renderAt('/analysis');
    expect(await screen.findByText('The engine bridge is not running', {}, opts)).toBeInTheDocument();
    expect(screen.queryByTestId('step-performance')).toBeNull();
    expect(screen.getByText('No demo data is shown instead.')).toBeInTheDocument();
    expect(screen.queryByTestId('engine-data-badge')).toBeNull();
  });

  it('refuses an answer that claims live, even with the right shape', async () => {
    fakeBridge({ '/analyze/performance': () => new Response(JSON.stringify({ engineFunction: 'x', live: true, result: PERF }), { status: 200, headers: HEADERS }) });
    renderAt('/analysis');
    const perf = await screen.findByTestId('step-performance', {}, opts);
    fireEvent.click(within(perf).getByRole('button', { name: 'Load invented example' }));
    fireEvent.click(within(perf).getByRole('button', { name: 'Analyse with the engine' }));
    expect(await within(perf).findByRole('alert', {}, opts)).toBeInTheDocument();
    expect(screen.queryByTestId('performance-result')).toBeNull();
  });
});

describe('Orchestrator page: the engine orchestrator run', () => {
  it('runs a task in the engine and shows its decision, reasons and role statuses', async () => {
    const f = fakeBridge(ROUTES);
    renderAt('/orchestrator');
    const card = await screen.findByTestId('engine-run', {}, opts);
    await waitFor(() => expect(within(card).getByRole('button', { name: 'lead-review' })).toBeInTheDocument(), opts);
    fireEvent.click(within(card).getByRole('button', { name: 'lead-review' }));
    const result = await within(card).findByTestId('engine-run-result', {}, opts);
    expect(result).toHaveAttribute('data-decision', 'ready-for-owner-review');
    expect(result).toHaveTextContent('live: false · published: false');
    expect(result).toHaveTextContent('fixed invented brief');
    expect(sentTo(f, '/orchestrator/simulate')).toEqual([{ task: 'lead-review' }]); // Q6: only the task name is sent
  });
});

// ---------- the local project store on screen ----------
const PID = '22222222-2222-4222-8222-222222222222';
const j = (v: unknown, status = 200) => () => new Response(JSON.stringify(v), { status, headers: HEADERS });
const STORE = {
  '/store/status': j({ available: true, file: 'collector.db', schemaVersion: 2, integrity: true, audit: { ok: true, rows: 2, brokenAt: null }, projects: 1, note: 'x' }),
  '/projects': j({ projects: [{ id: PID, name: 'Invented project', createdAt: '2026-12-12T00:00:00.000Z', archived: false }] }),
  '/projects/items/save': j({ item: { id: 'it-1', title: 'Ads performance', type: 'ai-collector-app-performance-view' } }),
  '/audit': j({ chain: { ok: true, rows: 2, brokenAt: null }, records: [
    { seq: 2, at: '2026-12-12T00:01:00.000Z', actor: 'owner', action: 'item.save', projectId: PID, detail: {}, hash: 'b'.repeat(64) },
    { seq: 1, at: '2026-12-12T00:00:00.000Z', actor: 'owner', action: 'project.create', projectId: PID, detail: {}, hash: 'a'.repeat(64) }] }),
  '/approvals/list': j({ approvals: [] }),
};

describe('engine project store on screen', () => {
  it('nothing is saved until the owner chooses a project and presses Save; then exactly that result is sent', async () => {
    const f = fakeBridge({ ...ROUTES, ...STORE });
    renderAt('/analysis');
    const step = await screen.findByTestId('step-performance', {}, opts);
    fireEvent.click(within(step).getByRole('button', { name: /example/i }));
    fireEvent.click(within(step).getByRole('button', { name: 'Analyse with the engine' }));
    await screen.findByTestId('performance-result', {}, opts);
    expect(screen.queryByTestId('save-performance')).toBeNull(); // no project chosen yet
    fireEvent.click(await screen.findByRole('button', { name: 'Invented project' }, opts));
    fireEvent.click(await screen.findByTestId('save-performance', {}, opts));
    await screen.findByText('Saved to the project', {}, opts);
    const sent = sentTo(f, '/projects/items/save');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ projectId: PID, title: 'Ads performance', result: { type: 'ai-collector-app-performance-view' } });
    expect(localStorage.getItem('aic.engine.projectId')).toBe(PID);
  });

  it('the audit card shows the chain check and the records', async () => {
    fakeBridge({ ...STORE });
    const { EngineAuditCard } = await import('@/components/bridge/EngineStore');
    const core = new Core(new MemoryKV());
    core.signIn('demo-owner');
    render(<Providers client={makeQueryClient()} locale="en" core={core}><EngineAuditCard /></Providers>);
    const chain = await screen.findByTestId('audit-chain', {}, opts);
    expect(chain.dataset.ok).toBe('true');
    expect(screen.getByText('project.create')).toBeInTheDocument();
    expect(screen.getByText('item.save')).toBeInTheDocument();
  });

  it('a closed store is shown as closed, with its reason, never as empty', async () => {
    fakeBridge({ '/store/status': j({ available: false, file: 'collector.db', reason: 'The audit chain is broken at record 3.' }) });
    const { EngineAuditCard } = await import('@/components/bridge/EngineStore');
    const core = new Core(new MemoryKV());
    core.signIn('demo-owner');
    render(<Providers client={makeQueryClient()} locale="en" core={core}><EngineAuditCard /></Providers>);
    expect(await screen.findByText('The audit chain is broken at record 3.', {}, opts)).toBeInTheDocument();
    expect(screen.queryByTestId('audit-chain')).toBeNull();
  });
});
