import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppRoutes, Providers, makeQueryClient } from '@/App';
import { Core } from '@/core/core';
import { MemoryKV } from '@/core/storage';
import { draftsToCsv, type SavedDraft } from '@/core/creative';

function signedInCore(enableCheck = true) {
  const core = new Core(new MemoryKV());
  core.signIn('demo-owner');
  if (enableCheck) core.setSkillEnabled('copy-compliance', true);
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
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function fillBrief(language: 'en' | 'ar-msa' | 'ar-eg' = 'en', over: Partial<Record<'p' | 'a' | 'b', string>> = {}) {
  await screen.findByTestId('draft-variants', {}, opts);
  type('Product or offer', over.p ?? 'Photo course');
  type('Audience segment', over.a ?? 'beginners');
  type('Main benefit', over.b ?? 'better photos');
  fireEvent.change(document.getElementById('c-lang')!, { target: { value: language } });
  fireEvent.click(screen.getByTestId('draft-variants'));
}

beforeEach(() => localStorage.clear());

describe('Creative studio page', () => {
  it('the old /copywriting address leads to the studio', async () => {
    renderAt('/copywriting', signedInCore());
    expect(await screen.findByRole('heading', { level: 1, name: 'Creative studio' }, opts)).toBeInTheDocument();
  });

  it('asks for a complete brief, then drafts four checked variants', async () => {
    renderAt('/creative', signedInCore());
    await screen.findByTestId('draft-variants', {}, opts);
    fireEvent.click(screen.getByTestId('draft-variants'));
    expect(screen.getByRole('status')).toHaveTextContent('Fill product, audience and benefit first.');
    await fillBrief();
    for (const angle of ['pain', 'gain', 'proof', 'offer']) {
      expect(screen.getByTestId(`variant-${angle}`)).toBeInTheDocument();
      expect(screen.getByTestId(`verdict-${angle}`)).toHaveTextContent('pass');
    }
    expect(screen.getByRole('status')).toHaveTextContent('not written by AI');
  });

  it('drafts in Egyptian Arabic and in Modern Standard Arabic with their own wording', async () => {
    const core = signedInCore();
    const eg = renderAt('/creative', core);
    await fillBrief('ar-eg', { p: 'دورة التصوير', a: 'المبتدئين', b: 'صور أحسن' });
    const egText = (screen.getByLabelText(/^Primary text/, { selector: '#t-gain' }) as HTMLTextAreaElement).value;
    expect(egText).toContain('ابدأوا على مهلكم مع');
    expect(screen.getByTestId('verdict-gain')).toHaveTextContent('pass');
    eg.unmount();
    renderAt('/creative', core);
    await fillBrief('ar-msa', { p: 'دورة التصوير', a: 'المبتدئين', b: 'صور أفضل' });
    expect((screen.getByLabelText(/^Primary text/, { selector: '#t-gain' }) as HTMLTextAreaElement).value).toContain('ابدؤوا بالسرعة');
  });

  it('editing a variant re-runs the check; copy that is blocked cannot be saved', async () => {
    const core = signedInCore();
    renderAt('/creative', core);
    await fillBrief();
    fireEvent.change(screen.getByLabelText(/^Headline/, { selector: '#h-gain' }), { target: { value: 'Meta-approved photo course' } });
    expect(screen.getByTestId('verdict-gain')).toHaveTextContent('block');
    expect(screen.getByTestId('issues-gain')).toHaveTextContent('unverified-platform-claim');
    fireEvent.click(screen.getByTestId('save-gain'));
    expect(screen.getByRole('status')).toHaveTextContent('blocked copy is not saved');
    expect(core.copyDrafts()).toHaveLength(0);
  });

  it('a checked variant is saved as a draft that needs owner approval, and appears in the list', async () => {
    const core = signedInCore();
    renderAt('/creative', core);
    await fillBrief();
    fireEvent.click(screen.getByTestId('save-offer'));
    expect(screen.getByRole('status')).toHaveTextContent('Nothing was published');
    const saved = core.copyDrafts<SavedDraft & { language: string; angle: string; cta: string }>();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ status: 'draft-needs-owner-approval', language: 'en', angle: 'offer', cta: 'learn-more', verdict: 'pass', headline: 'Try Photo course' });
    expect(within(screen.getByTestId('saved-drafts')).getByText('Try Photo course')).toBeInTheDocument();
    expect(screen.getByTestId('download-csv')).toBeInTheDocument();
    // the file the button writes
    expect(draftsToCsv(saved)).toContain('Try Photo course');
  });

  it('shows an image brief and a four-scene storyboard that follow the variant chosen', async () => {
    renderAt('/creative', signedInCore());
    await fillBrief();
    const brief = screen.getByTestId('creative-brief');
    expect(within(brief).getAllByTestId('image-concept')).toHaveLength(3);
    expect(within(brief).getByTestId('storyboard').querySelectorAll('tbody tr')).toHaveLength(4);
    expect(within(brief).getAllByText('Struggling to get better photos?').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByTestId('use-proof'));
    expect(within(screen.getByTestId('creative-brief')).getAllByText('See Photo course in action').length).toBeGreaterThan(0);
  });

  it('the studio stays behind the owner switch for the check', async () => {
    renderAt('/creative', signedInCore(false));
    expect(await screen.findByTestId('enable-copy-compliance', {}, opts)).toBeInTheDocument();
    expect(screen.queryByTestId('draft-variants')).toBeNull();
  });
});
