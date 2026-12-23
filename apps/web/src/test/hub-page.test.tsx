// AI Hub: every agent shows department, engine role, connector and an honest status,
// read live from the bridge when it runs; nothing is ever shown as live. Also in Arabic.
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes, Providers, makeQueryClient } from '@/App';
import { Core } from '@/core/core';
import { MemoryKV } from '@/core/storage';
import { AGENTS, isRunnable } from '@/core/agents';
import { hubStatus } from '@/pages/Hub';
import { HEADERS, fakeBridge } from './bridge-fixtures';

const opts = { timeout: 15000 };
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: HEADERS });
const statusBody = { engineFunction: 'connector.status', live: false, result: { provider: 'mock', kind: 'mock', model: 'sonnet', simulated: true, caps: { perCallUsd: 0.5, perDayUsd: 2 }, spentTodayUsd: 0, keyHeld: false, live: false } };

function show(locale: 'en' | 'ar' = 'en') {
  const core = new Core(new MemoryKV());
  core.signIn('demo-owner');
  render(<Providers client={makeQueryClient()} locale={locale} core={core}><MemoryRouter initialEntries={['/hub']}><AppRoutes /></MemoryRouter></Providers>);
}
beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('AI Hub', () => {
  it('status rule: runnable agents are mock only, the rest catalogue only, never live', () => {
    for (const a of AGENTS) {
      expect(hubStatus(a, true)).toBe(isRunnable(a) ? 'mock-runnable' : 'catalogue-only');
      expect(hubStatus(a, false)).toBe(isRunnable(a) ? 'mock-bridge-down' : 'catalogue-only');
    }
  });

  it('with the bridge running: every agent has a row, the connector is the stand-in, 0 real providers', async () => {
    vi.stubGlobal('fetch', fakeBridge({ '/connector/status': () => json(statusBody) }));
    show();
    expect(await screen.findByTestId('hub-lock', {}, opts)).toHaveTextContent(/No real AI provider is connected/);
    await waitFor(() => expect(screen.getByTestId('hub-provider')).toHaveTextContent('mock · sonnet'), opts);
    expect(screen.getByTestId('hub-agents')).toHaveTextContent(String(AGENTS.length));
    expect(screen.getByTestId('hub-runnable')).toHaveTextContent(String(AGENTS.filter(isRunnable).length));
    expect(screen.getByTestId('hub-live')).toHaveTextContent(/^0 \//);
    for (const a of AGENTS) expect(screen.getByTestId(`hub-agent-${a.id}`)).toBeInTheDocument();
    const runnable = AGENTS.find(isRunnable)!;
    await waitFor(() => expect(screen.getByTestId(`hub-agent-${runnable.id}`)).toHaveAttribute('data-status', 'mock-runnable'), opts);
    expect(within(screen.getByTestId(`hub-agent-${runnable.id}`)).getByText(/simulated/)).toBeInTheDocument();
  });

  it('with the bridge down: runnable agents say they need the bridge', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    show();
    const runnable = AGENTS.find(isRunnable)!;
    await waitFor(() => expect(screen.getByTestId(`hub-agent-${runnable.id}`)).toHaveAttribute('data-status', 'mock-bridge-down'), opts);
    expect(screen.getByTestId('hub-provider')).toHaveTextContent('—');
  });

  it('works in Arabic', async () => {
    vi.stubGlobal('fetch', fakeBridge({ '/connector/status': () => json(statusBody) }));
    show('ar');
    expect(await screen.findByTestId('hub-lock', {}, opts)).toHaveTextContent(/لا يوجد مزوّد ذكاء اصطناعي حقيقي متصل/);
    expect(screen.getAllByText('مركز الذكاء الاصطناعي').length).toBeGreaterThan(0);
  });
});
