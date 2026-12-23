// The AI connector screen (mock only): live lock, status, preview, single-use approval,
// the simulated run, spending, the closed-store state, and the same in Arabic.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes, Providers, makeQueryClient } from '@/App';
import { Core } from '@/core/core';
import { MemoryKV } from '@/core/storage';
import { HEADERS, fakeBridge } from './bridge-fixtures';

const opts = { timeout: 15000 };
const HASH = 'ab'.repeat(32);
const CAPS = { perCallUsd: 0.05, perDayUsd: 0.5 };
let spent: number | null;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });
const statusBody = () => ({ engineFunction: 'connector.status', live: false, result: { provider: 'mock', kind: 'mock', model: 'mock-model', simulated: true, caps: CAPS, spentTodayUsd: spent, keyHeld: false, live: false } });
const previewBody = (prompt: string) => ({ engineFunction: 'connector.preview', live: false, result: { provider: 'mock', model: 'mock-model', simulated: true, prompt, promptWasMasked: prompt.includes('[email]'), maxOutputTokens: 400, maxCostUsd: 0.0123, caps: CAPS, hash: HASH } });
const runBody = () => ({ engineFunction: 'connector.request', live: false, result: { simulated: true, provider: 'mock', model: 'mock-model', text: 'SIMULATED reply', outputWasMasked: false, usage: { inputTokens: 10, outputTokens: 20 }, costUsd: 0.002, realCostUsd: 0, spentTodayUsd: spent } });

function bridgeWith(extra: Record<string, () => Response | Promise<Response>> = {}) {
  let used = false;
  const f = fakeBridge({
    '/connector/status': () => json(statusBody()),
    '/connector/preview': () => json(previewBody('Write one caption.')),
    '/connector/run': () => {
      if (used) return json({ error: { code: 'not-approved', message: 'Not approved: this approval was already used. Nothing was sent.' } }, 403);
      used = true; spent = (spent ?? 0) + 0.002; return json(runBody());
    },
    ...extra,
  });
  return f;
}
function show(locale: 'en' | 'ar' = 'en') {
  const core = new Core(new MemoryKV());
  core.signIn('demo-owner');
  return render(<Providers client={makeQueryClient()} locale={locale} core={core}><MemoryRouter initialEntries={['/connector']}><AppRoutes /></MemoryRouter></Providers>);
}
beforeEach(() => { localStorage.clear(); spent = 0; });
afterEach(() => vi.unstubAllGlobals());

describe('AI connector screen', () => {
  it('shows the live lock, the stand-in provider, no key and the spending left', async () => {
    bridgeWith();
    show();
    expect(await screen.findByTestId('connector-lock', {}, opts)).toHaveTextContent('Live AI is LOCKED');
    expect(await screen.findByTestId('connector-provider', {}, opts)).toHaveTextContent('mock');
    expect(screen.getByTestId('connector-key')).toHaveTextContent('No');
    expect(screen.getByTestId('connector-day-cap')).toHaveTextContent('$0.5');
    expect(screen.getByTestId('connector-remaining')).toHaveTextContent('$0.5');
  });

  it('preview shows the masked text and the largest cost; approve runs it once and the screen asks for a new preview', async () => {
    const f = bridgeWith();
    show();
    fireEvent.change(await screen.findByLabelText('Text for the stand-in provider', {}, opts), { target: { value: 'Write one caption.' } });
    expect(screen.queryByTestId('connector-preview')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    const card = await screen.findByTestId('connector-preview', {}, opts);
    expect(within(card).getByTestId('connector-shown-text')).toHaveTextContent('Write one caption.');
    expect(within(card).getByTestId('connector-estimate')).toHaveTextContent('$0.0123');
    fireEvent.click(within(card).getByTestId('connector-approve'));
    expect(await screen.findByTestId('connector-result', {}, opts)).toHaveTextContent('SIMULATED reply');
    expect(screen.getByTestId('connector-result-cost')).toHaveTextContent('real money spent: $0.0');
    await waitFor(() => expect(screen.getByTestId('connector-spent')).toHaveTextContent('$0.002'), opts);
    expect(screen.queryByTestId('connector-preview')).toBeNull(); // the approval is used up
    const run = f.mock.calls.find(([u]) => String(u).endsWith('/connector/run'))!;
    expect(JSON.parse(String(run[1]?.body))).toEqual({ prompt: 'Write one caption.', approvedHash: HASH });
  });

  it('a refused run (approval already used) says nothing was sent', async () => {
    bridgeWith({ '/connector/run': () => json({ error: { code: 'not-approved', message: 'Not approved: this approval was already used. Nothing was sent.' } }, 403) });
    show();
    fireEvent.change(await screen.findByLabelText('Text for the stand-in provider', {}, opts), { target: { value: 'Write one caption.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    fireEvent.click(await screen.findByTestId('connector-approve', {}, opts));
    const alert = await screen.findByTestId('connector-error', {}, opts);
    expect(alert).toHaveTextContent('Nothing was sent');
    expect(alert).toHaveTextContent('already used');
    expect(screen.queryByTestId('connector-result')).toBeNull();
  });

  it('a closed local store: spending unreadable, a warning, and a refused call says the store is closed', async () => {
    spent = null;
    bridgeWith({ '/connector/preview': () => json({ error: { code: 'store-unavailable', message: 'The spending book is not available, so nothing was sent. The local store is closed.' } }, 503) });
    show();
    expect(await screen.findByTestId('connector-spent', {}, opts)).toHaveTextContent('—');
    expect(screen.getByTestId('connector-remaining')).toHaveTextContent('—');
    fireEvent.change(screen.getByLabelText('Text for the stand-in provider'), { target: { value: 'Hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(await screen.findByTestId('connector-error', {}, opts)).toHaveTextContent('local store is closed');
  });

  it('the bridge not running: instructions, no form', async () => {
    show(); // setup.ts: every fetch fails
    expect(await screen.findByTestId('bridge-down', {}, opts)).toHaveTextContent('npm run bridge');
    expect(screen.getByTestId('connector-lock')).toBeInTheDocument();
    expect(screen.queryByTestId('connector-form')).toBeNull();
  });

  it('the client refuses a connector answer that says live, a key held or real money spent', async () => {
    const { createBridgeClient } = await import('@/api/bridge/bridgeClient');
    const mk = (path: string, body: unknown) => createBridgeClient('http://x', async (u) => (u.endsWith(path) ? json(body) : json({}, 404)));
    const bad = statusBody(); (bad.result as { keyHeld: boolean }).keyHeld = true;
    await expect(mk('/connector/status', bad).connectorStatus()).rejects.toThrow();
    const run = runBody(); run.result.realCostUsd = 0.5;
    await expect(mk('/connector/run', run).connectorRun('x', HASH)).rejects.toThrow();
    const live = { ...previewBody('x'), live: true };
    await expect(mk('/connector/preview', live).connectorPreview('x')).rejects.toThrow();
  });

  it('works in Arabic: right-to-left labels, the lock and the simulated result', async () => {
    bridgeWith();
    show('ar');
    expect(await screen.findByTestId('connector-lock', {}, opts)).toHaveTextContent('الذكاء الاصطناعي المباشر مقفل');
    fireEvent.change(await screen.findByLabelText('نص للمزوّد البديل', {}, opts), { target: { value: 'اكتب تعليقًا واحدًا.' } });
    fireEvent.click(screen.getByRole('button', { name: 'معاينة' }));
    fireEvent.click(await screen.findByTestId('connector-approve', {}, opts));
    const result = await screen.findByTestId('connector-result', {}, opts);
    expect(result).toHaveTextContent('محاكاة');
    expect(screen.getByTestId('connector-key')).toHaveTextContent('لا');
  });
});
