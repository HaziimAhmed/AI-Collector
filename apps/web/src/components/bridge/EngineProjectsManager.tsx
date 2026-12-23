// Manage the owner's engine projects and store backups (engine mode, through the bridge).
// Archive hides a project and makes it read-only; nothing is deleted. Restoring a backup
// replaces the local store, after the bridge has saved the current store as a safety copy.
// Every action asks first and writes one record to the engine audit log.
import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArchiveRestore, DatabaseBackup, History, Loader2 } from 'lucide-react';
import { bridge, type StoreBackup, type StoreProject } from '@/api/bridge/bridgeClient';
import { setActiveProject, useActiveProject } from '@/api/bridge/activeProject';
import { useBi } from '@/core/react';
import { useI18n } from '@/lib/i18n';
import { Notice } from '@/components/common/Kit';
import { ErrorNotice } from '@/components/common/States';
import { BridgeDownLine, EngineDataBadge, useBridgeState } from './BridgeParts';
import { useProjects, useStoreStatus } from './EngineStore';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

export const useBackups = (enabled: boolean) => useQuery({ queryKey: ['store', 'backups'], queryFn: () => bridge.listBackups(), enabled, retry: false });

function useWhen() {
  const { locale } = useI18n();
  return (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  };
}

/** Shared top of both cards: bridge down, store closed, or the content. */
function StoreGate({ children }: { children: (ready: boolean) => ReactNode }) {
  const b = useBi();
  const { state, connected } = useBridgeState();
  const status = useStoreStatus(connected);
  if (!connected) return <BridgeDownLine state={state} />;
  if (status.data && !status.data.data.available) return <Notice tone="bad">{b('The local store is closed', 'المخزن المحلي مغلق')}: <span dir="ltr">{status.data.data.reason}</span></Notice>;
  return <>{children(status.data?.data.available === true)}</>;
}

export function EngineProjectsManager() {
  const b = useBi();
  const when = useWhen();
  const { connected } = useBridgeState();
  const status = useStoreStatus(connected);
  const projects = useProjects(connected && status.data?.data.available === true);
  const active = useActiveProject();
  const qc = useQueryClient();
  const [target, setTarget] = useState<{ project: StoreProject; archive: boolean } | null>(null);
  const [done, setDone] = useState<{ name: string; archived: boolean } | null>(null);
  const change = useMutation({
    mutationFn: ({ project, archive }: { project: StoreProject; archive: boolean }) => (archive ? bridge.archiveProject(project.id) : bridge.restoreProject(project.id)),
    onSuccess: (r, { archive }) => {
      if (archive && r.data.id === active) setActiveProject(null); // an archived project cannot be worked in
      setDone({ name: r.data.name, archived: archive }); // translated when shown, so a language switch follows
      setTarget(null);
      void qc.invalidateQueries();
    },
  });
  const list = projects.data?.data ?? [];
  const open = list.filter((p) => !p.archived);
  const archived = list.filter((p) => p.archived);
  const ask = (project: StoreProject, archive: boolean) => { change.reset(); setDone(null); setTarget({ project, archive }); };

  const row = (p: StoreProject) => (
    <li key={p.id} className="flex flex-wrap items-center gap-2 py-2" data-testid={`project-row-${p.archived ? 'archived' : 'open'}`}>
      <span className="min-w-0 flex-1 break-words font-medium" dir="auto">{p.name}</span>
      {p.id === active && <Badge variant="outline">{b('Working in', 'تعمل فيه')}</Badge>}
      <span className="text-xs text-muted-foreground">{when(p.createdAt)}</span>
      {p.archived
        ? <Button size="sm" variant="outline" onClick={() => ask(p, false)} data-testid="restore-project"><ArchiveRestore />{b('Restore', 'استعِد')}</Button>
        : <Button size="sm" variant="outline" onClick={() => ask(p, true)} data-testid="archive-project"><Archive />{b('Archive', 'أرشِف')}</Button>}
    </li>
  );

  return (
    <Card data-testid="engine-project-manager">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2"><Archive className="h-5 w-5" />{b('Manage engine projects', 'إدارة مشاريع المحرك')} <EngineDataBadge /></CardTitle>
        <CardDescription>{b('Archiving hides a project and makes it read-only. Nothing is deleted, and you can restore it at any time. Each change is written to the audit log.', 'الأرشفة تخفي المشروع وتجعله للقراءة فقط. لا يُحذف شيء، ويمكنك استعادته في أي وقت. يُسجَّل كل تغيير في سجل التدقيق.')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <StoreGate>{(ready) => !ready || !projects.data ? (projects.isError ? <ErrorNotice error={projects.error} fallback={b('Could not read the projects.', 'تعذرت قراءة المشاريع.')} /> : <Loader2 className="h-4 w-4 animate-spin" />) : (
          <>
            {done && <p role="status" className="text-good" data-testid="project-change-done">{done.archived ? b('Archived:', 'أُرشف:') : b('Restored:', 'استُعيد:')} <span dir="auto">{done.name}</span></p>}
            <section>
              <h3 className="mb-1 font-semibold">{b(`Active projects (${open.length})`, `المشاريع النشطة (${open.length})`)}</h3>
              {open.length === 0 ? <p className="text-muted-foreground">{b('No active projects. Create one above.', 'لا مشاريع نشطة. أنشئ مشروعًا بالأعلى.')}</p> : <ul className="divide-y">{open.map(row)}</ul>}
            </section>
            <section>
              <h3 className="mb-1 font-semibold">{b(`Archived (${archived.length})`, `المؤرشفة (${archived.length})`)}</h3>
              {archived.length === 0 ? <p className="text-muted-foreground">{b('No archived projects.', 'لا مشاريع مؤرشفة.')}</p> : <ul className="divide-y">{archived.map(row)}</ul>}
            </section>
          </>
        )}</StoreGate>
        <ConfirmDialog
          open={target !== null}
          onOpenChange={(o) => { if (!o) setTarget(null); }}
          pending={change.isPending}
          title={target?.archive ? b('Archive this project?', 'أرشفة هذا المشروع؟') : b('Restore this project?', 'استعادة هذا المشروع؟')}
          body={target && (target.archive ? (
            <>
              <p><strong dir="auto">{target.project.name}</strong> {b('will be hidden from the project list and become read-only: nothing new can be saved or recorded in it.', 'سيُخفى من قائمة المشاريع ويصبح للقراءة فقط: لا يمكن حفظ أو تسجيل شيء جديد فيه.')}</p>
              <p>{b('Nothing is deleted. Its saved results and decisions stay, and you can restore it at any time. One record is written to the audit log.', 'لا يُحذف شيء. تبقى نتائجه وقراراته المحفوظة، ويمكنك استعادته في أي وقت. يُكتب سجل واحد في سجل التدقيق.')}</p>
            </>
          ) : (
            <p><strong dir="auto">{target.project.name}</strong> {b('comes back to the project list and can be used again. One record is written to the audit log.', 'يعود إلى قائمة المشاريع ويمكن استخدامه مرة أخرى. يُكتب سجل واحد في سجل التدقيق.')}</p>
          ))}
          confirmLabel={target?.archive ? b('Archive project', 'أرشِف المشروع') : b('Restore project', 'استعِد المشروع')}
          cancelLabel={b('Cancel', 'إلغاء')}
          onConfirm={() => target && change.mutate(target)}
        >
          {change.isError && <ErrorNotice error={change.error} fallback={b('Nothing was changed.', 'لم يتغير شيء.')} />}
        </ConfirmDialog>
      </CardContent>
    </Card>
  );
}

export function EngineBackupsCard() {
  const b = useBi();
  const when = useWhen();
  const { state, connected } = useBridgeState();
  const status = useStoreStatus(connected);
  // The list and Restore also work while the store is closed (that is when a restore is needed);
  // only "Back up now" needs an open store.
  const known = connected && status.data !== undefined;
  const closed = known && status.data?.data.available !== true;
  const backups = useBackups(known);
  const qc = useQueryClient();
  const [target, setTarget] = useState<StoreBackup | null>(null);
  const [done, setDone] = useState<{ file: string; safetyCopy: string | null } | null>(null);
  const backup = useMutation({ mutationFn: () => bridge.backup(), onSuccess: () => { setDone(null); void qc.invalidateQueries(); } });
  const restore = useMutation({
    mutationFn: (file: string) => bridge.restoreBackup(file),
    onSuccess: (r) => { setDone({ file: r.data.file, safetyCopy: r.data.safetyCopy }); setTarget(null); void qc.invalidateQueries(); },
  });
  const list = backups.data?.data ?? [];
  return (
    <Card data-testid="engine-backups">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2"><DatabaseBackup className="h-5 w-5" />{b('Store backups', 'النسخ الاحتياطية للمخزن')} <EngineDataBadge /></CardTitle>
        <CardDescription>{b('Copies of the whole local store in AI-Collector-data/backups on this computer. Restoring one puts every project, result, decision and audit record back as they were then.', 'نسخ من المخزن المحلي كاملًا في AI-Collector-data/backups على هذا الجهاز. استعادة نسخة تعيد كل المشاريع والنتائج والقرارات وسجلات التدقيق كما كانت حينها.')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!connected ? <BridgeDownLine state={state} /> : !known ? <Loader2 className="h-4 w-4 animate-spin" /> : (
          <>
            {closed ? (
              <div data-testid="store-closed-restore">
                <Notice tone="bad">{b('The local store is closed', 'المخزن المحلي مغلق')}: <span dir="ltr">{status.data?.data.reason}</span>. {b('You can restore a backup below. The closed file is kept, unopened, as a safety copy.', 'يمكنك استعادة نسخة احتياطية أدناه. يُحفظ الملف المغلق كما هو كنسخة أمان.')}</Notice>
              </div>
            ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" disabled={backup.isPending} onClick={() => backup.mutate()} data-testid="backup-now">{backup.isPending ? <Loader2 className="animate-spin" /> : <DatabaseBackup />}{b('Back up now', 'انسخ احتياطيًا الآن')}</Button>
              {backup.data && <span className="text-xs text-muted-foreground" dir="ltr" data-testid="backup-made">{backup.data.data.file}</span>}
            </div>
            )}
            {backup.isError && <ErrorNotice error={backup.error} fallback={b('Backup failed.', 'فشل النسخ الاحتياطي.')} />}
            {done && (
              <div role="status" className="space-y-1 rounded-md border border-good/30 bg-good/5 p-3" data-testid="restore-done">
                <p className="font-semibold text-good">{b('Backup restored.', 'استُعيدت النسخة الاحتياطية.')} <span dir="ltr">{done.file}</span></p>
                {done.safetyCopy && <p>{b('The store as it was just before is kept as a safety copy. Restore it to undo:', 'حُفظ المخزن كما كان قبل الاستعادة مباشرة كنسخة أمان. استعدها للتراجع:')} <span dir="ltr">{done.safetyCopy}</span></p>}
              </div>
            )}
            {!backups.data ? (backups.isError ? <ErrorNotice error={backups.error} fallback={b('Could not read the backups.', 'تعذرت قراءة النسخ الاحتياطية.')} /> : <Loader2 className="h-4 w-4 animate-spin" />)
              : list.length === 0 ? <p className="text-muted-foreground" data-testid="no-backups">{closed ? b('No backups to restore. See RECOVERY.md for the steps by hand.', 'لا نسخ احتياطية للاستعادة. راجع RECOVERY.md للخطوات اليدوية.') : b('No backups yet. Press Back up now to make one.', 'لا نسخ احتياطية بعد. اضغط انسخ احتياطيًا الآن لإنشاء واحدة.')}</p>
              : (
                <ul className="divide-y">{list.map((x) => (
                  <li key={x.file} className="flex flex-wrap items-center gap-2 py-2" data-testid="backup-row">
                    <History className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    <span className="font-medium">{when(x.createdAt)}</span>
                    {x.safetyCopy && <Badge variant="outline">{b('Safety copy before a restore', 'نسخة أمان قبل استعادة')}</Badge>}
                    <span className="min-w-0 break-all text-xs text-muted-foreground" dir="ltr">{x.file} · {Math.max(1, Math.round(x.bytes / 1024))} KB</span>
                    <Button size="sm" variant="outline" className="ms-auto" onClick={() => { restore.reset(); setTarget(x); }} data-testid="restore-backup">{b('Restore', 'استعِد')}</Button>
                  </li>))}</ul>
              )}
          </>
        )}
        <ConfirmDialog
          open={target !== null}
          onOpenChange={(o) => { if (!o) setTarget(null); }}
          pending={restore.isPending}
          destructive
          title={b('Restore this backup?', 'استعادة هذه النسخة الاحتياطية؟')}
          body={target && (
            <>
              <p>{b('The whole local store goes back to', 'سيعود المخزن المحلي كاملًا إلى حالته في')} <strong>{when(target.createdAt)}</strong>{b(': projects, saved results, decisions and the audit log.', ': المشاريع والنتائج المحفوظة والقرارات وسجل التدقيق.')}</p>
              <p>{b('Anything changed after that leaves the store, but it is not lost: first the bridge saves the current store as a safety copy, which you can restore to undo this. One record is written to the audit log.', 'أي تغيير بعد ذلك يخرج من المخزن، لكنه لا يضيع: يحفظ الجسر أولًا المخزن الحالي كنسخة أمان يمكنك استعادتها للتراجع. يُكتب سجل واحد في سجل التدقيق.')}</p>
            </>
          )}
          confirmLabel={b('Restore backup', 'استعِد النسخة')}
          cancelLabel={b('Cancel', 'إلغاء')}
          onConfirm={() => target && restore.mutate(target.file)}
        >
          {restore.isError && <ErrorNotice error={restore.error} fallback={b('Nothing was changed.', 'لم يتغير شيء.')} />}
        </ConfirmDialog>
      </CardContent>
    </Card>
  );
}
