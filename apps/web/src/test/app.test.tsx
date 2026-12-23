import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { Core } from '@/core/core';
import { MemoryKV } from '@/core/storage';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AppRoutes, Providers, makeQueryClient } from '@/App';

export function signedInCore(role: 'owner' | 'editor' | 'viewer' = 'owner') {
  localStorage.clear();
  const core = new Core(new MemoryKV());
  core.signIn(`demo-${role}`);
  return core;
}

function renderAt(path: string, locale: 'en' | 'ar' = 'en', core: Core | null = signedInCore()) {
  return render(
    <Providers client={makeQueryClient()} locale={locale} core={core ?? new Core(new MemoryKV())}>
      <MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>
    </Providers>,
  );
}

describe('app', () => {
  it('renders the dashboard with simulated labels', async () => {
    renderAt('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' }, { timeout: 20000 })).toBeInTheDocument();
    expect((await screen.findAllByTestId('simulated-badge', {}, { timeout: 15000 })).length).toBeGreaterThan(1);
    expect(await screen.findByText('Research runs', {}, { timeout: 15000 })).toBeInTheDocument();
  }, 60000); // the first page load compiles the app: allow time on a busy machine

  it('switches to Arabic with right-to-left layout', async () => {
    renderAt('/', 'ar');
    expect(await screen.findByRole('heading', { level: 1, name: 'لوحة التحكم' }, { timeout: 15000 })).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('ar');
  });

  it('lists twelve agents with every permission off and none live', async () => {
    renderAt('/agents');
    fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Engine marketing team' }, { timeout: 15000 }));
    const cards = await screen.findAllByTestId('agent-card', {}, { timeout: 15000 });
    expect(cards).toHaveLength(12);
    for (const card of cards) {
      const pills = card.querySelectorAll('[data-permission]');
      expect(pills).toHaveLength(4);
      pills.forEach((p) => expect(p.getAttribute('data-on')).toBe('false'));
      expect(within(card).getByRole('switch')).toBeDisabled();
    }
  });

  it('shows the not-found screen for an unknown address', async () => {
    renderAt('/nowhere');
    expect(await screen.findByText('Page not found', {}, { timeout: 15000 })).toBeInTheDocument();
  });

  it('labels Meta options as to verify in Ads Manager', async () => {
    renderAt('/planning');
    const badges = await screen.findAllByText('To verify in Ads Manager', {}, { timeout: 15000 });
    expect(badges.length).toBeGreaterThan(0);
    await act(async () => {});
  });
});
