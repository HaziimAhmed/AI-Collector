// The Campaigns screen: lock shown, owner types the budget, review, approval request,
// owner decision, edit withdraws the approval, launch refused, and the same in Arabic.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppRoutes, Providers, makeQueryClient } from '@/App';
import { Core } from '@/core/core';
import { MemoryKV } from '@/core/storage';

const opts = { timeout: 15000 };
const future = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

function show(locale: 'en' | 'ar' = 'en', role: 'owner' | 'editor' = 'owner') {
  const core = new Core(new MemoryKV());
  core.signIn(`demo-${role}`);
  render(<Providers client={makeQueryClient()} locale={locale} core={core}><MemoryRouter initialEntries={['/campaigns']}><AppRoutes /></MemoryRouter></Providers>);
  return core;
}
const type = (id: string, value: string) => fireEvent.change(document.getElementById(id)!, { target: { value } });

function fillForm(daily = '250', cap = '5000') {
  type('c-name', 'Spring leads test');
  type('c-countries', 'EG');
  type('c-daily', daily);
  type('c-cap', cap);
  type('c-start', future(2));
  type('c-end', future(31));
}

beforeEach(() => localStorage.clear());

describe('Campaigns screen', () => {
  it('shows the launch lock and an empty budget form with no default numbers', async () => {
    show();
    expect(await screen.findByTestId('campaign-lock', {}, opts)).toHaveTextContent(/Launch is LOCKED/);
    fireEvent.click(screen.getByTestId('campaign-new'));
    expect((document.getElementById('c-daily') as HTMLInputElement).value).toBe('');
    expect((document.getElementById('c-cap') as HTMLInputElement).value).toBe('');
    expect(screen.getByTestId('budget-summary')).toHaveTextContent(/Type a daily budget/);
  });

  it('runs the whole workflow and the launch button is refused', async () => {
    const core = show();
    fireEvent.click(await screen.findByTestId('campaign-new', {}, opts));
    fillForm('250', '5000');
    expect(screen.getByTestId('budget-max')).toHaveTextContent('5,000.00 EGP');
    expect(screen.getByTestId('budget-cap-binds')).toHaveTextContent(/20 full days/);
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    const card = await screen.findByTestId(/^campaign-cmp-/, {}, opts);
    expect(within(card).getByTestId('campaign-stage')).toHaveAttribute('data-stage', 'draft');
    fireEvent.click(within(card).getByRole('button', { name: 'Review settings' }));
    expect(within(card).getByTestId('campaign-stage')).toHaveAttribute('data-stage', 'in-review');
    fireEvent.click(within(card).getByRole('button', { name: 'Ask owner to approve launch' }));
    expect(within(card).getByTestId('campaign-stage')).toHaveAttribute('data-stage', 'launch-requested');
    fireEvent.click(within(card).getByRole('button', { name: 'Approve this version (owner)' }));
    expect(within(card).getByTestId('campaign-stage')).toHaveAttribute('data-stage', 'approved-locked');
    fireEvent.click(within(card).getByTestId('campaign-launch'));
    expect(screen.getByTestId('campaign-message')).toHaveTextContent(/backend server that does not exist/);
    expect(core.audit().some((a) => a.action === 'campaign.launch' && a.outcome === 'denied')).toBe(true);
  });

  it('editing the budget after approval sends it back to draft', async () => {
    const core = show();
    fireEvent.click(await screen.findByTestId('campaign-new', {}, opts));
    fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    const id = core.campaigns()[0].id;
    core.submitCampaignForReview(id);
    const req = core.requestCampaignLaunch(id);
    core.decideApproval(req.approvalId!, 'approved-recorded');
    const card = await screen.findByTestId(`campaign-${id}`, {}, opts);
    fireEvent.click(within(card).getByRole('button', { name: 'Edit' }));
    type('c-daily', '300');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    const again = await screen.findByTestId(`campaign-${id}`, {}, opts);
    expect(within(again).getByTestId('campaign-stage')).toHaveAttribute('data-stage', 'draft');
    expect(core.campaign(id)!.budget.dailyMinor).toBe(30000);
    expect(core.approvals().find((a) => a.id === req.approvalId)!.status).toBe('rejected');
  });

  it('review shows what is wrong instead of passing invalid settings', async () => {
    show();
    fireEvent.click(await screen.findByTestId('campaign-new', {}, opts));
    type('c-name', 'Rough idea');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    const card = await screen.findByTestId(/^campaign-cmp-/, {}, opts);
    fireEvent.click(within(card).getByRole('button', { name: 'Review settings' }));
    expect(screen.getByTestId('campaign-message')).toHaveTextContent(/daily budget above zero/);
  });

  it('an editor can ask for approval but cannot approve', async () => {
    const core = show('en', 'editor');
    fireEvent.click(await screen.findByTestId('campaign-new', {}, opts));
    fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    const id = core.campaigns()[0].id;
    const card = await screen.findByTestId(`campaign-${id}`, {}, opts);
    fireEvent.click(within(card).getByRole('button', { name: 'Review settings' }));
    fireEvent.click(within(card).getByRole('button', { name: 'Ask owner to approve launch' }));
    expect(within(card).queryByRole('button', { name: 'Approve this version (owner)' })).toBeNull();
  });

  it('works in Arabic', async () => {
    show('ar');
    expect(await screen.findByTestId('campaign-lock', {}, opts)).toHaveTextContent(/الإطلاق مقفل/);
    fireEvent.click(screen.getByTestId('campaign-new'));
    expect(screen.getByText('الميزانية اليومية')).toBeInTheDocument();
    fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'حفظ المسودة' }));
    const card = await screen.findByTestId(/^campaign-cmp-/, {}, opts);
    expect(within(card).getByTestId('campaign-stage')).toHaveTextContent('مسودة');
  });
});
