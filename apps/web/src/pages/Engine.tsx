// Engine bridge page: everything the local bridge offers, read live from the
// engine on this computer. Nothing here is demo data, and nothing is live:
// the engine's agents are placeholders and Stage 2 stays locked.
import { useState } from 'react';
import { CheckCircle2, ListOrdered, Loader2, ShieldCheck, XCircle } from 'lucide-react';
import { VALIDATE_TYPES, type ValidateType, type ValidationResult } from '@/api/bridge/bridgeClient';
import { ErrorNotice } from '@/components/common/States';
import { SAMPLES } from '@/api/engine-samples';
import { COMPETITOR_INPUT, DEMO_INPUT, generateLeads } from '@/api/mock/demo-inputs';
import { useBridgeAgents, useBridgeSkills, useBridgeTasks, useBridgeValidate } from '@/hooks/useBridge';
import { useBi } from '@/core/react';
import { PageHeader } from '@/components/common/PageHeader';
import { Notice, Select } from '@/components/common/Kit';
import { PermissionPills } from '@/components/common/Permissions';
import { BridgeDown, BridgeDownLine, BridgeView, EngineDataBadge, useBridgeState } from '@/components/bridge/BridgeParts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const MAX_BODY = 64 * 1024;

/** Invented example items (src/api/mock/demo-inputs and engine samples). Never real business data. */
const EXAMPLES: Record<ValidateType, () => unknown> = {
  'research-input': () => DEMO_INPUT,
  'research-output': () => SAMPLES.research.data,
  'audience-plan': () => SAMPLES.plans['4:60'].data,
  'competitor-input': () => COMPETITOR_INPUT,
  'lead-input': () => ({ leads: generateLeads() }),
};

function StatusCard() {
  const b = useBi();
  const { query, state } = useBridgeState();
  if (!query.isSuccess) return <BridgeDown state={state} error={query.error} onRetry={() => query.refetch()} />;
  const s = query.data.data;
  return (
    <Card data-testid="bridge-status">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2"><ShieldCheck className="h-5 w-5 text-good" />{b('Connected to the engine', 'متصل بالمحرك')} <EngineDataBadge /></CardTitle>
        <CardDescription>{s.note}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
          <div><dt className="text-muted-foreground">{b('Engine commit', 'إيداع المحرك')}</dt><dd dir="ltr" data-testid="engine-commit">{s.engineCommit ?? 'unknown'}</dd></div>
          <div><dt className="text-muted-foreground">{b('Engine branch', 'فرع المحرك')}</dt><dd dir="ltr">{s.engineBranch ?? 'unknown'}</dd></div>
          <div><dt className="text-muted-foreground">{b('Approved stage', 'المرحلة المعتمدة')}</dt><dd data-testid="approved-stage">{s.approvedStage ?? b('unreadable (treated as locked)', 'غير مقروءة (تعامل كمقفلة)')}</dd></div>
          <div><dt className="text-muted-foreground">{b('Locked stages', 'المراحل المقفلة')}</dt><dd dir="ltr">{s.lockedStages.join(', ') || '—'}</dd></div>
          <div><dt className="text-muted-foreground">{b('Live AI providers', 'مزودو الذكاء الاصطناعي المباشرون')}</dt><dd>{s.liveProviders} · live: false</dd></div>
          <div><dt className="text-muted-foreground">{b('Agents', 'الوكلاء')}</dt><dd>{s.agents}</dd></div>
          <div className="sm:col-span-2 lg:col-span-3"><dt className="text-muted-foreground">{b('Engine formats', 'صيغ المحرك')}</dt><dd dir="ltr" className="text-xs">{Object.entries(s.contracts).map(([k, v]) => `${k} v${v}`).join(' · ')}</dd></div>
          <div className="sm:col-span-2 lg:col-span-3"><dt className="text-muted-foreground">{b('The bridge offers', 'يقدّم الجسر')}</dt><dd dir="ltr" className="text-xs">{s.offers.join(' · ')}</dd></div>
        </dl>
        <div><p className="mb-1.5 text-muted-foreground">{b('Engine permissions', 'صلاحيات المحرك')}</p><PermissionPills permissions={s.permissions} /></div>
        <p className="text-xs text-muted-foreground">{b('Read by the bridge at', 'قرأه الجسر في')} <span dir="ltr">{s.readAt}</span> · {b('checked every 15 seconds', 'يُفحص كل 15 ثانية')}</p>
      </CardContent>
    </Card>
  );
}

function RolesCard() {
  const b = useBi();
  const { query: status, state, connected } = useBridgeState();
  const q = useBridgeAgents(connected);
  return (
    <Card>
      <CardHeader><CardTitle className="flex flex-wrap items-center gap-2">{b('Engine roles (registry)', 'أدوار المحرك (السجل)')} <EngineDataBadge /></CardTitle>
        <CardDescription>{b('The engine\'s own role registry. Agents are placeholders: none runs an AI model.', 'سجل الأدوار الخاص بالمحرك. الوكلاء بدائل: لا يشغّل أي منهم نموذج ذكاء اصطناعي.')}</CardDescription></CardHeader>
      <CardContent>
        <BridgeView connected={connected} state={state} statusError={status.error} onRetry={() => status.refetch()} query={q} compact>
          {(d) => (
            <div className="space-y-3">
              <p className="text-sm" data-testid="registry-check">{d.registryProblems.length === 0 ? b('Registry check: no problems found by the engine.', 'فحص السجل: لم يجد المحرك أي مشكلة.') : b(`Registry check: ${d.registryProblems.length} problem(s)`, `فحص السجل: ${d.registryProblems.length} مشكلة`)}</p>
              {d.registryProblems.length > 0 && <Notice tone="warn"><ul className="list-disc ps-5" dir="ltr">{d.registryProblems.map((p) => <li key={p}>{p}</li>)}</ul></Notice>}
              <div className="overflow-x-auto">
                <Table data-testid="engine-roles">
                  <TableHeader><TableRow><TableHead>{b('Role', 'الدور')}</TableHead><TableHead>{b('Agent', 'الوكيل')}</TableHead><TableHead>{b('Source', 'المصدر')}</TableHead><TableHead>{b('Needs', 'يحتاج')}</TableHead><TableHead>{b('Output', 'المخرج')}</TableHead><TableHead>{b('Skill', 'المهارة')}</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {Object.entries(d.roles).map(([id, r]) => (
                      <TableRow key={id} data-role={id}>
                        <TableCell dir="ltr" className="font-medium">{id}{r.runner === false ? ' (code)' : ''}</TableCell>
                        <TableCell dir="ltr">{r.agent ?? '—'}{r.also ? ` + ${r.also}` : ''}</TableCell>
                        <TableCell dir="ltr">{r.source ?? '—'}</TableCell>
                        <TableCell dir="ltr" className="text-xs">{r.needs?.join(', ') || '—'}</TableCell>
                        <TableCell dir="ltr" className="text-xs">{r.outputType ?? '—'}</TableCell>
                        <TableCell dir="ltr" className="text-xs">{r.skill ?? '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <div><p className="mb-1.5 text-sm text-muted-foreground">{b('Locked permissions', 'الصلاحيات المقفلة')}</p><PermissionPills permissions={d.permissions} /></div>
            </div>
          )}
        </BridgeView>
      </CardContent>
    </Card>
  );
}

export function EngineTaskOrder({ compact }: { compact?: boolean }) {
  const b = useBi();
  const { query: status, state, connected } = useBridgeState();
  const q = useBridgeTasks(connected);
  return (
    <Card data-testid="engine-task-order">
      <CardHeader><CardTitle className="flex flex-wrap items-center gap-2"><ListOrdered className="h-5 w-5" />{b('Engine task order', 'ترتيب مهام المحرك')} <EngineDataBadge /></CardTitle>
        <CardDescription>{b('The order the engine\'s orchestrator plans for each task. Only the plan is read; nothing is run.', 'الترتيب الذي يخططه منسق المحرك لكل مهمة. تُقرأ الخطة فقط؛ لا يُشغَّل شيء.')}</CardDescription></CardHeader>
      <CardContent>
        <BridgeView connected={connected} state={state} statusError={status.error} onRetry={() => status.refetch()} query={q} compact>
          {(d) => (
            <div className={compact ? 'space-y-3' : 'grid gap-4 lg:grid-cols-3'}>
              {Object.entries(d.tasks).map(([name, t]) => (
                <div key={name} data-task={name} className="rounded-md border p-3">
                  <p className="mb-2 font-medium" dir="ltr">{name}</p>
                  <ol className="list-decimal space-y-0.5 ps-5 text-sm" dir="ltr">{t.order.map((r) => <li key={r}>{r}</li>)}</ol>
                </div>
              ))}
            </div>
          )}
        </BridgeView>
      </CardContent>
    </Card>
  );
}

export function EngineSkillsCard() {
  const b = useBi();
  const { query: status, state, connected } = useBridgeState();
  const q = useBridgeSkills(connected);
  return (
    <Card data-testid="engine-skills">
      <CardHeader><CardTitle className="flex flex-wrap items-center gap-2">{b('Engine foundation skills', 'مهارات أساس المحرك')} <EngineDataBadge /></CardTitle>
        <CardDescription>{b('The method files in the engine\'s foundation (name and title only), and which engine role uses each.', 'ملفات الأساليب في أساس المحرك (الاسم والعنوان فقط)، وأي دور في المحرك يستخدم كلًا منها.')}</CardDescription></CardHeader>
      <CardContent>
        <BridgeView connected={connected} state={state} statusError={status.error} onRetry={() => status.refetch()} query={q} compact>
          {(d) => (
            <ul className="grid gap-2 sm:grid-cols-2">
              {d.foundationSkills.map((s) => {
                const roles = Object.entries(d.roleSkills).filter(([, skill]) => skill === s.id).map(([role]) => role);
                return (
                  <li key={s.id} data-skill={s.id} className="rounded-md border p-3 text-sm">
                    <p className="font-medium">{s.title ?? s.id}</p>
                    <p className="text-xs text-muted-foreground" dir="ltr">{s.id}{roles.length ? ` · used by ${roles.join(', ')}` : ''}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </BridgeView>
      </CardContent>
    </Card>
  );
}

function ValidatorCard() {
  const b = useBi();
  const { state, connected } = useBridgeState();
  const [type, setType] = useState<ValidateType>('research-input');
  const [text, setText] = useState('');
  const [localError, setLocalError] = useState('');
  const validate = useBridgeValidate();
  const result: ValidationResult | undefined = validate.data?.data;

  const check = () => {
    setLocalError('');
    validate.reset();
    if (new TextEncoder().encode(text).length > MAX_BODY) return setLocalError(b('The item is larger than 64 KB, the bridge limit.', 'العنصر أكبر من 64 كيلوبايت، وهو حد الجسر.'));
    let item: unknown;
    try { item = JSON.parse(text); } catch { return setLocalError(b('This is not valid JSON. Nothing was sent.', 'هذا ليس JSON صالحًا. لم يُرسل شيء.')); }
    if (!item || typeof item !== 'object' || Array.isArray(item)) return setLocalError(b('The item must be a JSON object { … }. Nothing was sent.', 'يجب أن يكون العنصر كائن JSON { … }. لم يُرسل شيء.'));
    validate.mutate({ type, item });
  };

  return (
    <Card data-testid="engine-validator">
      <CardHeader><CardTitle className="flex flex-wrap items-center gap-2">{b('Check an item with the engine', 'افحص عنصرًا بالمحرك')} <EngineDataBadge /></CardTitle>
        <CardDescription>{b('The engine\'s own checker reads the item and lists every problem. Nothing is saved, run or sent anywhere else. Use invented data only.', 'يقرأ فاحص المحرك العنصر ويسرد كل مشكلة. لا يُحفظ شيء ولا يُشغَّل ولا يُرسل لأي مكان آخر. استخدم بيانات مُختلقة فقط.')}</CardDescription></CardHeader>
      <CardContent className="space-y-3">
        {!connected ? <BridgeDownLine state={state} /> : (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-56"><Select label={b('Item type', 'نوع العنصر')} value={type} onChange={(v) => { setType(v as ValidateType); validate.reset(); }} options={VALIDATE_TYPES.map((t) => ({ value: t, label: t }))} /></div>
              <Button variant="outline" size="sm" onClick={() => { setText(JSON.stringify(EXAMPLES[type](), null, 2)); validate.reset(); setLocalError(''); }}>{b('Load invented example', 'حمّل مثالًا مُختلقًا')}</Button>
            </div>
            <Textarea aria-label={b('Item as JSON', 'العنصر بصيغة JSON')} dir="ltr" className="min-h-48 font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} placeholder='{ "product": "…" }' />
            <Button onClick={check} disabled={!text.trim() || validate.isPending}>{validate.isPending && <Loader2 className="animate-spin" />}{b('Check with the engine', 'افحص بالمحرك')}</Button>
            {localError && <p role="alert" className="text-sm text-bad">{localError}</p>}
            {validate.isError && <ErrorNotice error={validate.error} fallback={b('The check failed.', 'فشل الفحص.')} />}
            {result && (
              <div data-testid="validation-result" data-ok={String(result.ok)} className="rounded-md border p-3 text-sm">
                <p className="flex items-center gap-2 font-medium">
                  {result.ok ? <CheckCircle2 className="h-5 w-5 text-good" /> : <XCircle className="h-5 w-5 text-bad" />}
                  {result.ok ? b('The engine accepts this item.', 'المحرك يقبل هذا العنصر.') : b(`The engine found ${result.errorCount} problem(s).`, `وجد المحرك ${result.errorCount} مشكلة.`)}
                  <Badge variant="outline" dir="ltr">{result.engineFunction}</Badge>
                </p>
                {result.errors.length > 0 && <ul className="mt-2 list-disc space-y-0.5 ps-5 text-xs text-muted-foreground" dir="ltr">{result.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>}
                {result.truncated && <p className="mt-1 text-xs text-muted-foreground">{b('Only the first 50 problems are shown.', 'تُعرض أول 50 مشكلة فقط.')}</p>}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

export default function Engine() {
  const b = useBi();
  return (
    <>
      <PageHeader simulated={false} title={b('Engine bridge', 'جسر المحرك')}
        description={b('Real data read from the AI-Collector engine on this computer through the local bridge. Read-only: the engine is never changed, no AI provider is called, and Stage 2 stays locked.', 'بيانات حقيقية تُقرأ من محرك AI-Collector على هذا الجهاز عبر الجسر المحلي. قراءة فقط: لا يُغيَّر المحرك، ولا يُستدعى أي مزود ذكاء اصطناعي، وتبقى المرحلة 2 مقفلة.')} />
      <div className="space-y-6">
        <StatusCard />
        <RolesCard />
        <EngineTaskOrder />
        <EngineSkillsCard />
        <ValidatorCard />
      </div>
    </>
  );
}
