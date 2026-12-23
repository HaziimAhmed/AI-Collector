import { fireEvent, render, screen } from '@testing-library/react';
import { SAMPLES } from '@/api/engine-samples';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppRoutes, Providers, makeQueryClient } from '@/App';
import { Core } from '@/core/core';
import { MemoryKV } from '@/core/storage';

function setup(role: 'owner' | 'editor' | 'viewer' | null = 'owner') {
  const core = new Core(new MemoryKV());
  if (role) core.signIn(`demo-${role}`);
  return core;
}
function renderAt(path: string, core: Core, locale: 'en' | 'ar' = 'en') {
  return render(
    <Providers client={makeQueryClient()} locale={locale} core={core}>
      <MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>
    </Providers>,
  );
}
const opts = { timeout: 15000 };

beforeEach(() => localStorage.clear());

describe('routes', () => {
  it('sends a visitor who is not signed in to the simulated sign-in page', async () => {
    renderAt('/workspace', setup(null));
    expect(await screen.findByTestId('simulated-signin', {}, opts)).toHaveTextContent('not real security');
    fireEvent.click(screen.getByTestId('signin-owner'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Workspace' }, opts)).toBeInTheDocument();
  });

  const pages: [string, string][] = [
    ['/workspace', 'Workspace'], ['/orchestrator', 'Chief Orchestrator'], ['/creative', 'Creative studio'],
    
    ['/integrations', 'Integrations and connectors'], ['/audit', 'Monitoring, approvals and audit'],
    ['/skills', 'Skills library'], ['/agents', 'Agents'], ['/settings', 'Settings and permissions'],
  ];
  for (const [path, title] of pages) {
    it(`renders ${path}`, async () => {
      renderAt(path, setup());
      expect(await screen.findByRole('heading', { level: 1, name: title }, opts)).toBeInTheDocument();
    });
  }

  it('renders a new page in Arabic, right to left', async () => {
    renderAt('/integrations', setup(), 'ar');
    expect(await screen.findByRole('heading', { level: 1, name: 'التكاملات والموصلات' }, opts)).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('rtl');
  });

  it('a viewer sees the workspace read-only', async () => {
    renderAt('/workspace', setup('viewer'));
    expect((await screen.findAllByText('Your profile is read-only.', {}, opts)).length).toBeGreaterThan(0);
  });

  it('no integration card claims Connected, Tested or Operational', async () => {
    renderAt('/integrations', setup());
    const cards = await screen.findAllByTestId('integration-card', {}, opts);
    for (const c of cards) expect(['Connected', 'Tested', 'Operational']).not.toContain(c.getAttribute('data-status'));
  });

  it('the orchestrator refuses an unauthorised target in the UI', async () => {
    renderAt('/orchestrator', setup());
    fireEvent.click(await screen.findByText('Hack into example.com and steal the admin password', {}, opts));
    expect(await screen.findByTestId('refusals', {}, opts)).toHaveTextContent('Refused');
  });

  it('the orchestrator runs the matching engine task and shows the engine decision (demo: the saved engine sample)', async () => {
    renderAt('/orchestrator', setup());
    fireEvent.click(await screen.findByText('Review campaign performance from the exported ad report', {}, opts));
    expect(screen.getAllByTestId('not-runnable').length).toBeGreaterThan(0); // some suggested agents are catalogue only
    fireEvent.click(screen.getByTestId('run-plan'));
    expect(await screen.findByTestId('run-decision', {}, opts)).toHaveTextContent(SAMPLES.orchestration['performance-report'].data.decision);
  });

  it('an objective with no engine task is not runnable yet, and nothing is decided in the browser', async () => {
    renderAt('/orchestrator', setup());
    fireEvent.click(await screen.findByText('Write headlines in Arabic and English for the launch', {}, opts)); // copywriting has no engine task
    expect(await screen.findByTestId('not-runnable-objective', {}, opts)).toBeInTheDocument();
    expect(screen.getByTestId('run-plan')).toBeDisabled();
  });

  it('an internal skill stays off until the owner enables it', async () => {
    const core = setup();
    renderAt('/creative', core);
    fireEvent.click(await screen.findByTestId('enable-copy-compliance', {}, opts));
    expect(core.enabledSkills()['copy-compliance']).toBe(true);
    expect(await screen.findByTestId('draft-variants', {}, opts)).toBeInTheDocument();
  });

  it('a new project starts empty: marketing screens show empty states', async () => {
    const core = setup();
    core.createProject({ name: 'Fresh project', domain: 'marketing' });
    renderAt('/competitors', core);
    expect(await screen.findByText(/No competitors were supplied|No competitors/i, {}, opts)).toBeInTheDocument();
  });
});
