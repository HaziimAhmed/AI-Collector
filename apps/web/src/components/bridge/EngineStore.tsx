// The owner's local project store, shown through the bridge: choose or create an
// engine project, save an engine result to it (only when the owner presses Save),
// record a decision, and read the audit log with its chain check.
// Nothing here changes Meta or spends money; recording a decision is a record only.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Database, Loader2, Save, ShieldAlert } from 'lucide-react';
import { bridge } from '@/api/bridge/bridgeClient';
import { setActiveProject, useActiveProject } from '@/api/bridge/activeProject';
import { ErrorNotice } from '@/components/common/States';
import { useBi } from '@/core/react';
import { Notice } from '@/components/common/Kit';
import { BridgeDownLine, EngineDataBadge, useBridgeState } from './BridgeParts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';


export const useStoreStatus = (connected: boolean) => useQuery({ queryKey: ['store', 'status'], queryFn: () => bridge.storeStatus(), enabled: connected, retry: false });
export const useProjects = (connected: boolean) => useQuery({ queryKey: ['store', 'projects'], queryFn: () => bridge.listProjects(), enabled: connected, retry: false });
export const useAuditLog = (connected: boolean) => useQuery({ queryKey: ['store', 'audit'], queryFn: () => bridge.getAudit(), enabled: connected, retry: false });
export const useApprovals = (connected: boolean, projectId: string | null) =>
  useQuery({ queryKey: ['store', 'approvals', projectId], queryFn: () => bridge.listApprovals(projectId), enabled: connected && !!projectId, retry: false });

/** Every store write changes the audit log and may change what the screens show. */
function useStoreRefresh() {
  const qc = useQueryClient();
  return () => { void qc.invalidateQueries(); };
}

export function EngineProjectPicker() {
  const b = useBi();
  const { state, connected } = useBridgeState();
  const status = useStoreStatus(connected);
  const projects = useProjects(connected && status.data?.data.available === true);
  const active = useActiveProject();
  const refresh = useStoreRefresh();
  const [name, setName] = useState('');
  const create = useMutation({
    mutationFn: (n: string) => bridge.createProject(n),
    onSuccess: (r) => { setActiveProject(r.data.id); setName(''); refresh(); },
  });
  // Archived projects are read-only, so they are not offered here (see Manage engine projects).
  const list = (projects.data?.data ?? []).filter((p) => !p.archived);
  const current = list.find((p) => p.id === active);
  return (
    <Card data-testid="engine-projects">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2"><Database className="h-5 w-5" />{b('Engine project', 'مشروع المحرك')} <EngineDataBadge /></CardTitle>
        <CardDescription>{b('Saved results live in a local file on this computer (AI-Collector-data, outside the code folder). Each project starts empty, and nothing is saved until you press Save.', 'تُحفظ النتائج في ملف محلي على هذا الجهاز (AI-Collector-data، خارج مجلد الكود). كل مشروع يبدأ فارغًا، ولا يُحفظ شيء حتى تضغط حفظ.')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!connected ? <BridgeDownLine state={state} /> : status.data && !status.data.data.available ? (
          <Notice tone="bad">{b('The local store is closed', 'المخزن المحلي مغلق')}: <span dir="ltr">{status.data.data.reason}</span></Notice>
        ) : (
          <>
            <p data-testid="active-project">{current ? <>{b('Working in', 'تعمل في')}: <strong dir="auto">{current.name}</strong></> : b('No project chosen yet.', 'لم يُختر مشروع بعد.')}</p>
            {list.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {list.map((p) => (
                  <Button key={p.id} size="sm" variant={p.id === active ? 'default' : 'outline'} onClick={() => { setActiveProject(p.id); refresh(); }}><span dir="auto">{p.name}</span></Button>
                ))}
              </div>
            )}
            <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) create.mutate(name.trim()); }}>
              <div><Label htmlFor="new-project">{b('New project name', 'اسم مشروع جديد')}</Label>
                <Input id="new-project" className="w-64" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder={b('A name only, no personal data', 'اسم فقط، بلا بيانات شخصية')} /></div>
              <Button type="submit" variant="outline" disabled={!name.trim() || create.isPending}>{create.isPending && <Loader2 className="animate-spin" />}{b('Create project', 'أنشئ مشروعًا')}</Button>
            </form>
            {create.isError && <ErrorNotice error={create.error} fallback={b('The project was not created.', 'لم يُنشأ المشروع.')} />}
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** Saves one engine result to the chosen project, only when the owner presses it. */
export function SaveResult({ title, result, testid }: { title: string; result: unknown; testid?: string }) {
  const b = useBi();
  const active = useActiveProject();
  const refresh = useStoreRefresh();
  const save = useMutation({ mutationFn: () => bridge.saveItem(active!, title, result), onSuccess: refresh });
  if (!active) return <p className="text-xs text-muted-foreground">{b('Choose an engine project above to save this result.', 'اختر مشروع محرك بالأعلى لحفظ هذه النتيجة.')}</p>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" data-testid={testid} disabled={save.isPending || save.isSuccess} onClick={() => save.mutate()}>
        {save.isPending ? <Loader2 className="animate-spin" /> : <Save />}{save.isSuccess ? b('Saved to the project', 'حُفظ في المشروع') : b('Save to the project', 'احفظ في المشروع')}
      </Button>
      {save.isError && <ErrorNotice className="basis-full" error={save.error} fallback={b('Not saved.', 'لم يُحفظ.')} />}
    </div>
  );
}

/** Records the owner's decision on one exact text. A record only: nothing is executed. */
export function RecordDecision({ action, text }: { action: string; text: string }) {
  const b = useBi();
  const active = useActiveProject();
  const refresh = useStoreRefresh();
  const record = useMutation({ mutationFn: (decision: 'approve' | 'refuse') => bridge.recordApproval({ projectId: active, action, text, decision }), onSuccess: refresh });
  if (!active) return null;
  if (record.isSuccess) return <Badge variant="outline" data-testid="decision-recorded">{record.variables === 'approve' ? b('Approval recorded (nothing executed)', 'سُجلت الموافقة (لم يُنفَّذ شيء)') : b('Refusal recorded', 'سُجل الرفض')}</Badge>;
  return (
    <span className="inline-flex items-center gap-1">
      <Button size="sm" variant="ghost" disabled={record.isPending} onClick={() => record.mutate('approve')}>{b('Record approval', 'سجّل موافقة')}</Button>
      <Button size="sm" variant="ghost" disabled={record.isPending} onClick={() => record.mutate('refuse')}>{b('Record refusal', 'سجّل رفضًا')}</Button>
      {record.isError && <ErrorNotice error={record.error} fallback={b('Not recorded.', 'لم يُسجَّل.')} />}
    </span>
  );
}

export function EngineApprovalsCard() {
  const b = useBi();
  const { state, connected } = useBridgeState();
  const active = useActiveProject();
  const q = useApprovals(connected, active);
  return (
    <Card data-testid="engine-approvals">
      <CardHeader><CardTitle className="flex flex-wrap items-center gap-2">{b('Recorded decisions (engine project)', 'القرارات المسجلة (مشروع المحرك)')} <EngineDataBadge /></CardTitle>
        <CardDescription>{b('Each record is single-use and tied to one exact text (kept as a fingerprint, not the text). Recording a decision never publishes, changes, pauses or spends anything.', 'كل سجل يُستخدم مرة واحدة ومرتبط بنص محدد (يُحفظ كبصمة، لا كنص). تسجيل القرار لا ينشر ولا يغيّر ولا يوقف ولا ينفق شيئًا.')}</CardDescription></CardHeader>
      <CardContent className="text-sm">
        {!connected ? <BridgeDownLine state={state} /> : !active ? <p className="text-muted-foreground">{b('No engine project chosen.', 'لم يُختر مشروع محرك.')}</p>
          : q.isError ? <ErrorNotice error={q.error} fallback={b('Could not read the decisions.', 'تعذرت قراءة القرارات.')} />
          : !q.data ? <Loader2 className="h-4 w-4 animate-spin" />
          : q.data.data.length === 0 ? <p className="text-muted-foreground">{b('No decisions recorded in this project yet.', 'لا قرارات مسجلة في هذا المشروع بعد.')}</p>
          : (
            <ul className="divide-y">{q.data.data.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2 py-2"><Badge variant={a.decision === 'approve' ? 'good' : 'bad'}>{a.decision}</Badge><span dir="ltr">{a.action}</span>
                <span className="text-xs text-muted-foreground" dir="ltr">{a.decidedAt}</span>{a.usedAt && <Badge variant="outline">{b('used', 'استُخدم')}</Badge>}</li>))}</ul>
          )}
      </CardContent>
    </Card>
  );
}

export function EngineAuditCard() {
  const b = useBi();
  const { state, connected } = useBridgeState();
  const status = useStoreStatus(connected);
  const q = useAuditLog(connected && status.data?.data.available === true);
  const refresh = useStoreRefresh();
  const backup = useMutation({ mutationFn: () => bridge.backup(), onSuccess: refresh });
  const chain = q.data?.data.chain;
  return (
    <Card data-testid="engine-audit">
      <CardHeader><CardTitle className="flex flex-wrap items-center gap-2">{b('Engine audit log (local store)', 'سجل تدقيق المحرك (المخزن المحلي)')} <EngineDataBadge /></CardTitle>
        <CardDescription>{b('Append-only and hash-chained: the chain check finds any record changed by the app. It cannot stop the owner of this computer from replacing the file.', 'سجل يُضاف إليه فقط ومتسلسل بالبصمات: يكشف الفحص أي سجل غيّره التطبيق. لا يمنع مالك هذا الجهاز من استبدال الملف.')}</CardDescription></CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!connected ? <BridgeDownLine state={state} /> : status.data && !status.data.data.available ? (
          <Notice tone="bad">{b('The local store is closed', 'المخزن المحلي مغلق')}: <span dir="ltr">{status.data.data.reason}</span></Notice>
        ) : !q.data ? (q.isError ? <ErrorNotice error={q.error} fallback={b('Could not read the audit log.', 'تعذرت قراءة سجل التدقيق.')} /> : <Loader2 className="h-4 w-4 animate-spin" />) : (
          <>
            <p className="flex flex-wrap items-center gap-2" data-testid="audit-chain" data-ok={String(chain!.ok)}>
              {chain!.ok ? <CheckCircle2 className="h-5 w-5 text-good" /> : <ShieldAlert className="h-5 w-5 text-bad" />}
              {chain!.ok ? b(`Chain check passed: ${chain!.rows} record(s).`, `نجح فحص السلسلة: ${chain!.rows} سجل.`) : b(`Chain broken at record ${chain!.brokenAt}.`, `السلسلة مكسورة عند السجل ${chain!.brokenAt}.`)}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" disabled={backup.isPending} onClick={() => backup.mutate()}>{backup.isPending && <Loader2 className="animate-spin" />}{b('Back up the store now', 'انسخ المخزن احتياطيًا الآن')}</Button>
              {backup.data && <span className="text-xs text-muted-foreground" dir="ltr">{backup.data.data.folder}/{backup.data.data.file}</span>}
              {backup.isError && <ErrorNotice className="basis-full" error={backup.error} fallback={b('Backup failed.', 'فشل النسخ الاحتياطي.')} />}
            </div>
            {q.data.data.records.length === 0 ? <p className="text-muted-foreground">{b('No records yet.', 'لا سجلات بعد.')}</p> : (
              <ol className="max-h-80 divide-y overflow-auto" dir="ltr">{q.data.data.records.map((r) => (
                <li key={r.seq} className="flex flex-wrap gap-2 py-1.5 text-xs"><span className="tabular-nums text-muted-foreground">#{r.seq}</span><span>{r.at}</span><Badge variant="outline">{r.action}</Badge><span className="text-muted-foreground">{r.actor}</span></li>))}</ol>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
