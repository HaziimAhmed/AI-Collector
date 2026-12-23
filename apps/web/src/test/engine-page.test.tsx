// Step 3c: the screens connected to the bridge. Loading, connected, not running,
// refused, unexpected answers, the validator flow, and the header indicator.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes, Providers, makeQueryClient } from '@/App';
import { Core } from '@/core/core';
import { MemoryKV } from '@/core/storage';
import { COMMIT, HEADERS, STATUS, fakeBridge } from './bridge-fixtures';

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

describe('Engine bridge page', () => {
  it('shows real bridge data when the bridge answers: status, roles, task order, skills', async () => {
    fakeBridge();
    renderAt('/engine');
    expect(await screen.findByRole('heading', { level: 1, name: 'Engine bridge' }, opts)).toBeInTheDocument();
    expect(await screen.findByTestId('engine-commit', {}, opts)).toHaveTextContent(COMMIT);
    expect(screen.getByTestId('approved-stage')).toHaveTextContent('1');
    const roles = await screen.findByTestId('engine-roles', {}, opts);
    expect(within(roles).getByText('intake-analyst')).toBeInTheDocument();
    expect(screen.getByTestId('registry-check')).toHaveTextContent('no problems');
    const order = screen.getByTestId('engine-task-order');
    await waitFor(() => expect(within(order).getByText('lead-review')).toBeInTheDocument(), opts);
    expect(within(order).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['lead-intelligence', 'data-analyst', 'reporting']);
    await waitFor(() => expect(within(screen.getByTestId('engine-skills')).getByText('Advertising copy')).toBeInTheDocument(), opts);
    expect(screen.getAllByTestId('engine-data-badge').length).toBeGreaterThanOrEqual(4);
    expect(within(screen.getByRole('main')).queryByText(/demo data/i)).toBeNull(); // the page itself carries no demo label
    const indicator = screen.getByTestId('bridge-indicator');
    await waitFor(() => expect(indicator).toHaveAttribute('data-state', 'connected'), opts);
    expect(indicator).toHaveTextContent('df4e836');
  });

  it('a bridge that is not running: clear instructions, no data and no demo data in its place', async () => {
    renderAt('/engine'); // setup.ts: every fetch fails, as with no bridge
    const down = await screen.findAllByTestId('bridge-down', {}, opts);
    expect(down[0]).toHaveAttribute('data-state', 'not-running');
    expect(down[0]).toHaveTextContent('npm run bridge');
    expect(down).toHaveLength(5); // the full card once, then one short line per section
    expect(down[0]).toHaveTextContent('No demo data is shown instead.');
    expect(screen.queryByTestId('engine-roles')).toBeNull();
    expect(screen.queryByTestId('engine-commit')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('bridge-indicator')).toHaveAttribute('data-state', 'not-running'), opts);
  });

  it('a refused app and an unexpected answer each get their own message', async () => {
    fakeBridge({ '/status': () => new Response(JSON.stringify({ error: { code: 'forbidden', message: 'Only the AI-Collector app on this computer may call the bridge.' } }), { status: 403, headers: HEADERS }) });
    const first = renderAt('/engine');
    expect((await screen.findAllByTestId('bridge-down', {}, opts))[0]).toHaveAttribute('data-state', 'refused');
    first.unmount();
    vi.unstubAllGlobals();
    fakeBridge({ '/status': () => new Response(JSON.stringify({ ...STATUS, live: true }), { status: 200, headers: HEADERS }) });
    renderAt('/engine');
    expect((await screen.findAllByTestId('bridge-down', {}, opts))[0]).toHaveAttribute('data-state', 'unexpected');
    expect(screen.queryByTestId('engine-commit')).toBeNull();
  });

  it('the validator: refuses invalid JSON locally, then shows the engine checker result', async () => {
    const f = fakeBridge();
    renderAt('/engine');
    const box = await screen.findByTestId('engine-validator', {}, opts);
    const textarea = await within(box).findByLabelText('Item as JSON', {}, opts);
    fireEvent.change(textarea, { target: { value: '{ not json' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Check with the engine' }));
    expect(within(box).getByRole('alert')).toHaveTextContent('not valid JSON');
    expect(f.mock.calls.some(([u]) => String(u).includes('/validate/'))).toBe(false);

    fireEvent.change(textarea, { target: { value: '{"geography": []}' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Check with the engine' }));
    const bad = await within(box).findByTestId('validation-result', {}, opts);
    expect(bad).toHaveAttribute('data-ok', 'false');
    expect(bad).toHaveTextContent('input.product: must be text');

    fireEvent.click(within(box).getByRole('button', { name: 'Load invented example' }));
    expect((textarea as HTMLTextAreaElement).value).toContain('"product"');
    fireEvent.click(within(box).getByRole('button', { name: 'Check with the engine' }));
    await waitFor(() => expect(within(box).getByTestId('validation-result')).toHaveAttribute('data-ok', 'true'), opts);
    expect(within(box).getByTestId('validation-result')).toHaveTextContent('The engine accepts this item.');
  });
});

describe('other screens connected to the bridge', () => {
  it('Skills shows the engine foundation skills; Orchestrator shows the engine task order', async () => {
    fakeBridge();
    const s = renderAt('/skills');
    await waitFor(() => expect(within(screen.getByTestId('engine-skills')).getByText('Market and competitor research')).toBeInTheDocument(), opts);
    s.unmount();
    renderAt('/orchestrator');
    await waitFor(() => expect(within(screen.getByTestId('engine-task-order')).getByText('lead-review')).toBeInTheDocument(), opts);
  });

  it('Agents compares the app copy with the engine registry and lists differences', async () => {
    fakeBridge(); // the fixture has only 2 roles, so the full app copy differs
    renderAt('/agents');
    fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Engine marketing team' }, opts));
    fireEvent.click(screen.getByRole('tab', { name: 'Engine marketing team' }));
    const diffs = await screen.findByTestId('registry-diffs', {}, opts);
    expect(diffs).toHaveTextContent('in the app copy, not in the engine');
  });

  it('without the bridge, those screens still work and say the bridge is not running', async () => {
    renderAt('/skills');
    expect(await screen.findByRole('heading', { level: 1, name: 'Skills library' }, opts)).toBeInTheDocument();
    await waitFor(() => expect(within(screen.getByTestId('engine-skills')).getByTestId('bridge-down')).toHaveAttribute('data-state', 'not-running'), opts);
    expect(screen.getAllByTestId('skill-card').length).toBeGreaterThan(0);
  });
});
