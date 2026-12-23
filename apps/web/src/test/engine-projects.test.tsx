// Projects screen (engine mode): archive and restore a project, restore a store backup,
// with a confirm step for each, in English and Arabic. Plus the three clear error states:
// bridge unreachable, research locked (423) and input refused by the privacy guard.
// A fake bridge answers in the exact shape the real one sends (bridge-store-archive.test.ts
// covers the real bridge).
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { Providers, makeQueryClient } from '@/App';
import { Core } from '@/core/core';
import { MemoryKV } from '@/core/storage';
import { ApiError } from '@/api/client';
import { createBridgeClient } from '@/api/bridge/bridgeClient';
import { EngineBackupsCard, EngineProjectsManager } from '@/components/bridge/EngineProjectsManager';
import { EngineProjectPicker } from '@/components/bridge/EngineStore';
import { ErrorNotice, ErrorState, errorKind } from '@/components/common/States';
import { HEADERS, fakeBridge } from './bridge-fixtures';

const opts = { timeout: 15000 };
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const j = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status, headers: HEADERS });
const refusal = (message: string, extra: Record<string, unknown> = {}) => j({ error: { code: 'invalid-input', message, details: [], ...extra } }, 400);
const project = (id: string, name: string, archived: boolean) => ({ id, name, createdAt: '2026-12-12T10:00:00.000Z', archived });
const BACKUP = { file: 'collector-2026-12-12T10-00-00-000Z.db', bytes: 40960, createdAt: '2026-12-12T10:00:00.000Z', safetyCopy: false };
const SAFETY = 'collector-2026-12-13T09-00-00-000Z-before-restore.db';

function store(projects = [project(A, 'Invented active', false), project(B, 'Invented old', true)]) {
  return {
    '/store/status': j({ available: true, file: 'collector.db', schemaVersion: 1, integrity: true, audit: { ok: true, rows: 3, brokenAt: null }, projects: projects.length }),
    '/projects': j({ projects }),
    '/store/backups': j({ backups: [BACKUP], folder: 'AI-Collector-data/backups' }),
    '/projects/archive': j({ project: project(A, 'Invented active', true) }),
    '/projects/restore': j({ project: project(B, 'Invented old', false) }),
    '/store/restore': j({ restored: { file: BACKUP.file, safetyCopy: SAFETY, folder: 'AI-Collector-data/backups', projects: 1 } }),
  };
}
const sentTo = (f: ReturnType<typeof fakeBridge>, path: string) => f.mock.calls.filter(([url]) => new URL(String(url)).pathname === path).map(([, init]) => JSON.parse(String((init as RequestInit).body)));

function show(ui: ReactNode, locale: 'en' | 'ar' = 'en') {
  const core = new Core(new MemoryKV());
  core.signIn('demo-owner');
  return render(<Providers client={makeQueryClient()} locale={locale} core={core}>{ui}</Providers>);
}
beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('Projects screen: archive and restore a project', () => {
  it('lists active and archived projects separately; the picker offers only active ones', async () => {
    fakeBridge(store());
    show(<><EngineProjectPicker /><EngineProjectsManager /></>);
    const manager = await screen.findByTestId('engine-project-manager');
    await within(manager).findByText('Active projects (1)', {}, opts);
    expect(within(manager).getByText('Archived (1)')).toBeInTheDocument();
    expect(within(manager).getAllByTestId('project-row-open')).toHaveLength(1);
    expect(within(manager).getAllByTestId('project-row-archived')).toHaveLength(1);
    const picker = screen.getByTestId('engine-projects');
    expect(within(picker).getByRole('button', { name: 'Invented active' })).toBeInTheDocument();
    expect(within(picker).queryByRole('button', { name: 'Invented old' })).toBeNull();
  });

  it('asks first: Cancel sends nothing; confirming archives, writes nothing else, and stops working in that project', async () => {
    localStorage.setItem('aic.engine.projectId', A);
    const f = fakeBridge(store());
    show(<EngineProjectsManager />);
    fireEvent.click(await screen.findByTestId('archive-project', {}, opts));
    const dialog = await screen.findByTestId('confirm-dialog');
    expect(dialog).toHaveTextContent('Archive this project?');
    expect(dialog).toHaveTextContent('Invented active');
    expect(dialog).toHaveTextContent('Nothing is deleted');
    expect(dialog).toHaveTextContent('One record is written to the audit log');
    fireEvent.click(within(dialog).getByTestId('confirm-cancel'));
    await waitFor(() => expect(screen.queryByTestId('confirm-dialog')).toBeNull());
    expect(sentTo(f, '/projects/archive')).toHaveLength(0);

    fireEvent.click(screen.getByTestId('archive-project'));
    fireEvent.click(within(await screen.findByTestId('confirm-dialog')).getByTestId('confirm-ok'));
    expect(await screen.findByTestId('project-change-done', {}, opts)).toHaveTextContent('Archived: Invented active');
    expect(sentTo(f, '/projects/archive')).toEqual([{ projectId: A }]);
    expect(sentTo(f, '/projects/restore')).toHaveLength(0);
    expect(localStorage.getItem('aic.engine.projectId')).toBeNull();
    await waitFor(() => expect(screen.queryByTestId('confirm-dialog')).toBeNull());
  });

  it('restores an archived project after confirming', async () => {
    const f = fakeBridge(store());
    show(<EngineProjectsManager />);
    fireEvent.click(await screen.findByTestId('restore-project', {}, opts));
    const dialog = await screen.findByTestId('confirm-dialog');
    expect(dialog).toHaveTextContent('Restore this project?');
    fireEvent.click(within(dialog).getByTestId('confirm-ok'));
    expect(await screen.findByTestId('project-change-done', {}, opts)).toHaveTextContent('Restored: Invented old');
    expect(sentTo(f, '/projects/restore')).toEqual([{ projectId: B }]);
  });

  it('a refusal stays in the dialog with the bridge\'s reason, and nothing is shown as done', async () => {
    fakeBridge({ ...store(), '/projects/archive': refusal('The project is already archived.') });
    show(<EngineProjectsManager />);
    fireEvent.click(await screen.findByTestId('archive-project', {}, opts));
    fireEvent.click(within(await screen.findByTestId('confirm-dialog')).getByTestId('confirm-ok'));
    const alert = await within(screen.getByTestId('confirm-dialog')).findByRole('alert', {}, opts);
    expect(alert).toHaveTextContent('already archived');
    expect(screen.queryByTestId('project-change-done')).toBeNull();
  });

  it('works in Arabic: Arabic labels and dialog text', async () => {
    fakeBridge(store());
    show(<EngineProjectsManager />, 'ar');
    expect(await screen.findByText('المشاريع النشطة (1)', {}, opts)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'أرشِف' }));
    const dialog = await screen.findByTestId('confirm-dialog');
    expect(dialog).toHaveTextContent('أرشفة هذا المشروع؟');
    expect(dialog).toHaveTextContent('لا يُحذف شيء');
    expect(within(dialog).getByRole('button', { name: 'إلغاء' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'أرشِف المشروع' })).toBeInTheDocument();
  });
});

describe('Projects screen: store backups', () => {
  it('lists backups; restoring asks first, explains the safety copy, then shows which copy undoes it', async () => {
    const f = fakeBridge(store());
    show(<EngineBackupsCard />);
    const row = await screen.findByTestId('backup-row', {}, opts);
    expect(row).toHaveTextContent(BACKUP.file);
    expect(row).toHaveTextContent('40 KB');
    fireEvent.click(within(row).getByTestId('restore-backup'));
    const dialog = await screen.findByTestId('confirm-dialog');
    expect(dialog).toHaveTextContent('Restore this backup?');
    expect(dialog).toHaveTextContent('safety copy');
    fireEvent.click(within(dialog).getByTestId('confirm-cancel'));
    await waitFor(() => expect(screen.queryByTestId('confirm-dialog')).toBeNull());
    expect(sentTo(f, '/store/restore')).toHaveLength(0);

    fireEvent.click(within(screen.getByTestId('backup-row')).getByTestId('restore-backup'));
    fireEvent.click(within(await screen.findByTestId('confirm-dialog')).getByTestId('confirm-ok'));
    const done = await screen.findByTestId('restore-done', {}, opts);
    expect(done).toHaveTextContent(BACKUP.file);
    expect(done).toHaveTextContent(SAFETY);
    expect(sentTo(f, '/store/restore')).toEqual([{ file: BACKUP.file }]);
  });

  it('while the store is closed, the backups stay listed and can be restored; Back up now is not offered', async () => {
    const closed = j({ available: false, reason: 'The database failed its integrity check.', file: 'collector.db' });
    const f = fakeBridge({ ...store(), '/store/status': closed, '/store/restore': j({ restored: { file: BACKUP.file, safetyCopy: SAFETY, folder: 'AI-Collector-data/backups', projects: 1, whileClosed: true } }) });
    show(<EngineBackupsCard />);
    const notice = await screen.findByTestId('store-closed-restore', {}, opts);
    expect(notice).toHaveTextContent('failed its integrity check');
    expect(notice).toHaveTextContent('restore a backup below');
    expect(screen.queryByTestId('backup-now')).toBeNull();
    const row = await screen.findByTestId('backup-row', {}, opts);
    fireEvent.click(within(row).getByTestId('restore-backup'));
    fireEvent.click(within(await screen.findByTestId('confirm-dialog')).getByTestId('confirm-ok'));
    const done = await screen.findByTestId('restore-done', {}, opts);
    expect(done).toHaveTextContent(BACKUP.file);
    expect(done).toHaveTextContent(SAFETY);
    expect(sentTo(f, '/store/restore')).toEqual([{ file: BACKUP.file }]);
  });

  it('a closed store with no backups points to the manual steps; a restore with no safety copy is accepted by the client', async () => {
    const closed = j({ available: false, reason: 'The database was written by a newer version (schema 2); this version reads schema 1 only.', file: 'collector.db' });
    fakeBridge({ ...store(), '/store/status': closed, '/store/backups': j({ backups: [], folder: 'AI-Collector-data/backups' }) });
    show(<EngineBackupsCard />);
    expect(await screen.findByTestId('no-backups', {}, opts)).toHaveTextContent('RECOVERY.md');
    const { checkRestore } = await import('@/api/bridge/bridgeClient');
    expect(checkRestore({ restored: { file: BACKUP.file, safetyCopy: null, folder: 'x', projects: 0, whileClosed: true } })).toMatchObject({ safetyCopy: null, whileClosed: true });
    expect(() => checkRestore({ restored: { file: BACKUP.file, safetyCopy: 5 } })).toThrow();
  });

  it('a damaged backup is refused with the store\'s reason, inside the dialog', async () => {
    fakeBridge({ ...store(), '/store/restore': refusal('This backup cannot be restored: The audit chain is broken at record 1.') });
    show(<EngineBackupsCard />);
    fireEvent.click(await screen.findByTestId('restore-backup', {}, opts));
    fireEvent.click(within(await screen.findByTestId('confirm-dialog')).getByTestId('confirm-ok'));
    expect(await within(screen.getByTestId('confirm-dialog')).findByRole('alert', {}, opts)).toHaveTextContent('audit chain is broken at record 1');
    expect(screen.queryByTestId('restore-done')).toBeNull();
  });

  it('says so when there are no backups, and Back up now makes one', async () => {
    const f = fakeBridge({ ...store(), '/store/backups': j({ backups: [], folder: 'AI-Collector-data/backups' }), '/store/backup': j({ backup: { file: BACKUP.file, folder: 'AI-Collector-data/backups' } }) });
    show(<EngineBackupsCard />, 'ar');
    expect(await screen.findByTestId('no-backups', {}, opts)).toHaveTextContent('لا نسخ احتياطية بعد');
    fireEvent.click(screen.getByTestId('backup-now'));
    expect(await screen.findByTestId('backup-made', {}, opts)).toHaveTextContent(BACKUP.file);
    expect(sentTo(f, '/store/backup')).toEqual([{}]);
  });
});

describe('clear error states', () => {
  const client = (respond: () => Response | Promise<Response>) => createBridgeClient('http://127.0.0.1:8787', async () => respond(), 2000);

  it('the client tells the three cases apart', async () => {
    await expect(createBridgeClient('http://127.0.0.1:8787', async () => { throw new TypeError('Failed to fetch'); }).getStatus()).rejects.toMatchObject({ code: 'not-connected' });
    await expect(client(j({ error: { code: 'locked', message: 'Live research needs Stage 2.' } }, 423)).analyze('/research', {})).rejects.toMatchObject({ code: 'locked' });
    await expect(client(refusal('A project name must be plain text with no personal data.', { reason: 'privacy' })).createProject('x')).rejects.toMatchObject({ code: 'privacy' });
    await expect(client(refusal('name must be text of 1 to 120 letters.')).createProject('')).rejects.toMatchObject({ code: 'invalid-input' });
  });

  it.each([
    ['not-connected', 'The engine bridge is not reachable', 'Start the bridge on this computer', 'جسر المحرك غير متاح', 'شغّل الجسر'],
    ['locked', 'Locked: this needs Stage 2', "owner's Stage 2 approval", 'مقفل: يحتاج هذا إلى المرحلة 2', 'موافقة المالك على المرحلة 2'],
    ['privacy', 'Refused: this looks like personal data', 'Remove names, phone numbers', 'مرفوض: يبدو أن هذا بيانات شخصية', 'احذف الأسماء'],
  ] as const)('%s: a title and what to do, in English and Arabic, on the full card and the compact notice', (code, title, help, titleAr, helpAr) => {
    const error = new ApiError('Bridge message.', code);
    expect(errorKind(error)).toBe(code);
    const en = show(<><ErrorState error={error} /><ErrorNotice error={error} fallback="x" /></>);
    for (const el of screen.getAllByTestId(`error-${code}`)) {
      expect(el).toHaveTextContent(title);
      expect(el).toHaveTextContent(help);
      expect(el).toHaveTextContent('Bridge message.');
    }
    en.unmount();
    show(<ErrorNotice error={error} fallback="x" />, 'ar');
    expect(screen.getByTestId(`error-${code}`)).toHaveTextContent(titleAr);
    expect(screen.getByTestId(`error-${code}`)).toHaveTextContent(helpAr);
  });

  it('other errors keep their own title and no extra advice', () => {
    show(<ErrorNotice error={new ApiError('Unknown fields.', 'invalid-input', ['unknown field: x'])} fallback="x" />);
    const el = screen.getByTestId('error-other');
    expect(el).toHaveTextContent('The input is not valid');
    expect(el).toHaveTextContent('unknown field: x');
    expect(el).not.toHaveTextContent('Remove names');
  });

  it('on screen: creating a project with a phone number shows the privacy state, and nothing is created', async () => {
    fakeBridge({ ...store([]), '/projects/create': refusal('A project name must be plain text with no personal data.', { reason: 'privacy' }) });
    show(<EngineProjectPicker />);
    fireEvent.change(await screen.findByLabelText('New project name', {}, opts), { target: { value: 'Call [number]' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }));
    const el = await screen.findByTestId('error-privacy', {}, opts);
    expect(el).toHaveTextContent('Refused: this looks like personal data');
    expect(el).toHaveTextContent('Nothing was saved');
    expect(localStorage.getItem('aic.engine.projectId')).toBeNull();
  });

  it('on screen: a bridge that stops answering mid-action shows the unreachable state', async () => {
    const f = fakeBridge(store());
    show(<EngineProjectsManager />);
    await screen.findByTestId('archive-project', {}, opts);
    f.mockImplementation(async () => { throw new TypeError('Failed to fetch'); });
    fireEvent.click(screen.getByTestId('archive-project'));
    fireEvent.click(within(await screen.findByTestId('confirm-dialog')).getByTestId('confirm-ok'));
    const el = await within(screen.getByTestId('confirm-dialog')).findByTestId('error-not-connected', {}, opts);
    expect(el).toHaveTextContent('Start the bridge on this computer');
  });
});
