import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { Providers, makeQueryClient } from '@/App';
import { ApiError, NoProjectError } from '@/api/client';
import { ErrorState } from '@/components/common/States';
import { Core } from '@/core/core';
import { MemoryKV } from '@/core/storage';

function show(error: unknown, locale: 'en' | 'ar' = 'en') {
  return render(
    <Providers client={makeQueryClient()} locale={locale} core={new Core(new MemoryKV())}>
      <MemoryRouter><ErrorState error={error} /></MemoryRouter>
    </Providers>,
  );
}

describe('no engine project chosen', () => {
  it('is still a not-found error for code that checks it', () => {
    const e = new NoProjectError('No engine project is chosen.');
    expect(e).toBeInstanceOf(ApiError);
    expect(e.code).toBe('not-found');
  });

  it('shows a friendly "start here" step with a link, not an alarm', () => {
    show(new NoProjectError('No engine project is chosen.'));
    const card = screen.getByTestId('no-project');
    expect(card).toHaveTextContent('Start with a project');
    expect(card).toHaveTextContent('No demo data is shown instead.');
    expect(screen.getByRole('link', { name: 'Go to Analyse files' })).toHaveAttribute('href', '/analysis');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('Not found')).toBeNull();
  });

  it('is shown in Arabic too', () => {
    show(new NoProjectError('x'), 'ar');
    expect(screen.getByTestId('no-project')).toHaveTextContent('ابدأ بمشروع');
  });

  it('every other error keeps the normal alert', () => {
    show(new ApiError('Nothing there.', 'not-found'));
    expect(screen.getByRole('alert')).toHaveTextContent('Not found');
    expect(screen.queryByTestId('no-project')).toBeNull();
  });
});
