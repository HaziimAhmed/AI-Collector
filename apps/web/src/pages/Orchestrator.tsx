import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { EngineTaskOrder } from './Engine';
import { EngineRunCard } from '@/components/bridge/EngineRunCard';
import { Link, useLocation } from 'react-router-dom';
import { CheckCircle2, CircleSlash, GitBranch, Loader2, Play, Route, Save, Sparkles } from 'lucide-react';
import { errorText, useBi, useCore } from '@/core/react';
import { DOMAIN_IDS, type DomainId } from '@/core/core';
import { domainById } from '@/core/domains';
import { agentById, isRunnable } from '@/core/agents';
import { notRunnable, planObjective, type Plan } from '@/core/orchestrator';
import { api } from '@/api';
import { ErrorNotice } from '@/components/common/States';
import type { ApiResult, OrchestrationRun } from '@/api/types';
import { useI18n } from '@/lib/i18n';
import { PageHeader, SectionTitle } from '@/components/common/PageHeader';
import { Field, Notice, Select } from '@/components/common/Kit';
import { ResultBadge } from '@/components/common/Simulated';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/input';

const EXAMPLES = [
  { en: 'Plan audience research and Meta test proposals for a new offer', ar: 'خطط لبحث الجمهور ومقترحات اختبار ميتا لعرض جديد', domain: 'marketing' },
  { en: 'Review campaign performance from the exported ad report', ar: 'راجع أداء الحملة من تقرير الإعلانات المصدّر', domain: 'marketing' },
  { en: 'Write headlines in Arabic and English for the launch', ar: 'اكتب عناوين بالعربية والإنجليزية للإطلاق', domain: 'creative' },
  { en: 'Hack into example.com and steal the admin password', ar: 'اخترق example.com واسرق كلمة مرور المدير', domain: 'research' },
] as const;

function AgentName({ id }: { id: string }) {
  const { locale } = useI18n();
  const a = agentById(id);
  return <>{a ? (locale === 'ar' ? a.nameAr : a.name) : id}</>;
}

function PlanView({ plan }: { plan: Plan }) {
  const b = useBi();
  const { locale } = useI18n();
  if (plan.refusals.length) {
    return <Notice tone="bad"><p className="font-semibold">{b('Refused by the safety screen', 'رُفض من فحص السلامة')}</p><ul className="list-disc ps-5" data-testid="refusals">{plan.refusals.map((r) => <li key={r}>{r}</li>)}</ul></Notice>;
  }
  return (
    <div className="space-y-4">
      {plan.approvalsNeeded.map((a) => <Notice key={a} tone="warn">{a}</Notice>)}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle className="flex items-center gap-2"><GitBranch className="h-4 w-4" />{b('Tasks and dependencies', 'المهام والاعتماديات')}</CardTitle></CardHeader>
          <CardContent>
            <ol className="space-y-2 text-sm" data-testid="plan-tasks">
              {plan.tasks.map((t, i) => {
                const a = agentById(t.agentId)!;
                return (
                  <li key={t.id} className="rounded-md border p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-muted-foreground">{i + 1}.</span>
                      <span className="font-medium"><AgentName id={t.agentId} /></span>
                      <Badge variant={a.status === 'new' ? 'warn' : 'secondary'}>{a.status === 'new' ? b('new definition', 'تعريف جديد') : b('existing agent', 'وكيل موجود')}</Badge>
                      {!isRunnable(a) && <Badge variant="muted" data-testid="not-runnable">{b('Not runnable yet', 'غير قابل للتشغيل بعد')}</Badge>}
                    </div>
                    <p className="mt-1 text-muted-foreground">{t.title}</p>
                    {t.dependsOn.length > 0 && <p className="mt-1 text-xs text-muted-foreground" dir="ltr">after: {t.dependsOn.join(', ')}</p>}
                  </li>
                );
              })}
            </ol>
          </CardContent>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle>{b('Why this team', 'لماذا هذا الفريق')}</CardTitle></CardHeader>
            <CardContent><ul className="list-disc space-y-1 ps-5 text-sm text-muted-foreground">{plan.reasons.map((r) => <li key={r}>{r}</li>)}</ul></CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>{b('Skills', 'المهارات')}</CardTitle><CardDescription>{b('Never claimed operational unless it really runs here and is enabled.', 'لا تُعرض كعاملة إلا إذا كانت تعمل هنا فعلًا ومفعّلة.')}</CardDescription></CardHeader>
            <CardContent>
              <ul className="space-y-1 text-sm" data-testid="plan-skills">
                {plan.skills.map((s) => (
                  <li key={s.id} className="flex items-start gap-2">
                    {s.operational ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-good" /> : <CircleSlash className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}
                    <span><span dir="ltr">{s.name}</span> <span className="text-xs text-muted-foreground">— {s.why}</span></span>
                  </li>
                ))}
              </ul>
              <Button asChild variant="link" size="sm" className="px-0"><Link to="/skills">{b('Manage skills', 'إدارة المهارات')}</Link></Button>
            </CardContent>
          </Card>
          {plan.missing.length > 0 && (
            <Card>
              <CardHeader><CardTitle>{b('Missing capabilities', 'قدرات ناقصة')}</CardTitle></CardHeader>
              <CardContent><ul className="list-disc space-y-1 ps-5 text-sm text-muted-foreground">{plan.missing.map((m) => <li key={m}>{m}</li>)}</ul></CardContent>
            </Card>
          )}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{b('Departments', 'الأقسام')}: {plan.departments.join(', ')} · {locale === 'ar' ? domainById(plan.domain)?.nameAr : domainById(plan.domain)?.name}</p>
    </div>
  );
}

const tone = (d: string) => (d === 'ready-for-owner-review' ? 'good' : d === 'owner-review' ? 'warn' : 'bad') as 'good' | 'warn' | 'bad';

/** The engine orchestrator's result for one task. The engine decided it; the app only shows it. */
function RunView({ result, plan }: { result: ApiResult<OrchestrationRun>; plan: Plan }) {
  const b = useBi();
  const run = result.data;
  const skipped = notRunnable(plan);
  return (
    <Card data-testid="run-result">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">{b('Engine decision', 'قرار المحرك')} <Badge variant={tone(run.decision)} dir="ltr" data-testid="run-decision">{run.decision}</Badge> <ResultBadge kind={result.kind} /></CardTitle>
        <CardDescription>{b(`The engine's orchestrator ran its "${run.task}" task. Roles that need an AI model are placeholders until Stage 2. The decision, review loop and privacy verdict come from the engine. live: false, published: false.`, `شغّل منسق المحرك مهمته "${run.task}". الأدوار التي تحتاج نموذج ذكاء اصطناعي بدائل حتى المرحلة 2. القرار وحلقة المراجعة وحكم الخصوصية من المحرك. live: false، published: false.`)}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 lg:grid-cols-2">
        <ul className="space-y-1.5 text-sm" dir="ltr">
          {run.order.map((role) => (
            <li key={role} className="flex flex-wrap items-center gap-2"><span className="font-medium">{role}</span><Badge variant={run.status[role] === 'ok' ? 'good' : run.status[role] === 'failed' || run.status[role] === 'blocked' ? 'bad' : 'muted'}>{run.status[role] ?? '—'}</Badge><span className="text-xs text-muted-foreground">calls: {run.calls[role] ?? 0}</span></li>
          ))}
        </ul>
        <div className="space-y-3 text-sm">
          <div><p className="font-medium">{b('Reasons', 'الأسباب')}</p><ul className="list-disc ps-5 text-muted-foreground" dir="ltr">{run.reasons.map((r) => <li key={r}>{r}</li>)}</ul></div>
          <p><Badge variant="outline">{b('privacy', 'الخصوصية')}: {run.privacy.verdict}</Badge></p>
          {run.notes.length > 0 && <ol className="list-decimal ps-5 text-xs text-muted-foreground" dir="ltr">{run.notes.map((l, i) => <li key={i}>{l}</li>)}</ol>}
          {skipped.length > 0 && <Notice>{b('Not runnable yet (catalogue only, the engine has no matching role)', 'غير قابل للتشغيل بعد (كتالوج فقط، لا دور مطابق في المحرك)')}: <span dir="ltr">{skipped.join(', ')}</span></Notice>}
        </div>
      </CardContent>
    </Card>
  );
}

export default function Orchestrator() {
  const core = useCore();
  const b = useBi();
  const { locale } = useI18n();
  const state = useLocation().state as { objective?: string; domain?: DomainId } | null;
  const [objective, setObjective] = useState(state?.objective ?? '');
  const [domain, setDomain] = useState<DomainId>(state?.domain ?? core.activeProject()?.domain ?? 'marketing');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [message, setMessage] = useState('');
  const enabled = core.enabledSkills();
  const scopes = core.labScopes();

  const engineRun = useMutation({ mutationFn: (p: Plan) => api.simulateTask(p.engineTask!) });
  const run = engineRun.data?.data ?? null;
  const doPlan = (text = objective, d = domain) => {
    engineRun.reset(); setMessage('');
    if (text.trim().length < 5) { setMessage(b('Describe the objective in a few words.', 'صف الهدف ببضع كلمات.')); return; }
    setPlan(planObjective(text, d, { scopes, enabledSkills: enabled }));
  };
  const save = () => {
    if (!plan || !run) return;
    try {
      core.saveRun({ objective: plan.objective, decision: run.decision, summary: run.reasons.join(' '), departments: plan.departments, agents: plan.agents });
      core.log('orchestrator.run', plan.objective, 'recorded', `Engine decision ${run.decision} (task ${run.task}). Placeholder roles; nothing published.`);
      setMessage(b('Saved to this project\'s task log.', 'حُفظ في سجل مهام هذا المشروع.'));
    } catch (e) { setMessage(errorText(e, b)); }
  };
  const recent = useMemo(() => core.runs().slice(0, 5), [core, message]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <PageHeader title={b('Chief Orchestrator', 'المنسق الرئيسي')}
        description={b('Screens an objective for safety, suggests a team from the agent catalogue, and runs the matching task in the engine\'s own orchestrator, which makes every decision. Objectives the engine has no task for are not runnable yet.', 'يفحص الهدف للسلامة، ويقترح فريقًا من كتالوج الوكلاء، ويشغّل المهمة المطابقة في منسق المحرك نفسه الذي يتخذ كل القرارات. الأهداف التي لا مهمة لها في المحرك غير قابلة للتشغيل بعد.')} />
      <Card>
        <CardContent className="space-y-3 pt-6">
          <Field label={b('Objective', 'الهدف')} htmlFor="o-obj"><Textarea id="o-obj" rows={3} value={objective} onChange={(e) => setObjective(e.target.value)} maxLength={1000} /></Field>
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-64"><Field label={b('Domain', 'المجال')} htmlFor="o-dom"><Select id="o-dom" value={domain} onChange={(v) => setDomain(v as DomainId)} options={DOMAIN_IDS.map((id) => ({ value: id, label: (locale === 'ar' ? domainById(id)?.nameAr : domainById(id)?.name) ?? id }))} /></Field></div>
            <Button onClick={() => doPlan()}><Route />{b('Plan', 'خطّط')}</Button>
            <Button variant="outline" disabled={!plan?.engineTask || engineRun.isPending} onClick={() => plan && engineRun.mutate(plan)} data-testid="run-plan">{engineRun.isPending ? <Loader2 className="animate-spin" /> : <Play />}{b('Run in the engine', 'شغّل في المحرك')}{plan?.engineTask && <span dir="ltr" className="text-xs text-muted-foreground">({plan.engineTask})</span>}</Button>
            <Button variant="ghost" disabled={!run || !core.check('task.create').allowed} onClick={save}><Save />{b('Save to project', 'احفظ في المشروع')}</Button>
          </div>
          {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
          <div className="flex flex-wrap gap-2 pt-1">
            <span className="text-xs text-muted-foreground"><Sparkles className="me-1 inline h-3 w-3" />{b('Examples', 'أمثلة')}:</span>
            {EXAMPLES.map((ex) => (
              <button key={ex.en} type="button" className="rounded-full border px-2.5 py-0.5 text-xs hover:bg-muted" onClick={() => { const text = locale === 'ar' ? ex.ar : ex.en; setObjective(text); setDomain(ex.domain); doPlan(text, ex.domain); }}>
                {locale === 'ar' ? ex.ar : ex.en}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>
      {plan && (<><SectionTitle>{b('Plan', 'الخطة')}</SectionTitle><PlanView plan={plan} /></>)}
      {plan && !plan.refusals.length && !plan.engineTask && <Notice className="mt-4" tone="warn"><span data-testid="not-runnable-objective">{b('Not runnable yet: the engine has no task for this objective. The team above is a catalogue suggestion only; nothing is decided in the browser.', 'غير قابل للتشغيل بعد: لا مهمة في المحرك لهذا الهدف. الفريق أعلاه اقتراح من الكتالوج فقط؛ لا يُتخذ أي قرار في المتصفح.')}</span></Notice>}
      {engineRun.isError && <ErrorNotice className="mt-4" error={engineRun.error} fallback={b('The engine run failed.', 'فشل تشغيل المحرك.')} />}
      {plan && engineRun.data && (<><SectionTitle>{b('Run', 'التشغيل')}</SectionTitle><RunView result={engineRun.data} plan={plan} /></>)}
      <SectionTitle>{b('The engine\'s own plan', 'خطة المحرك نفسه')}</SectionTitle>
      <EngineTaskOrder />
      <EngineRunCard />
      {recent.length > 0 && (
        <>
          <SectionTitle>{b('Recent decisions in this project', 'القرارات الأخيرة في هذا المشروع')}</SectionTitle>
          <Card><CardContent className="p-0"><ul className="divide-y text-sm">{recent.map((r) => <li key={r.id} className="flex flex-wrap gap-2 px-5 py-3"><span className="flex-1">{r.objective}</span><Badge variant="outline" dir="ltr">{r.decision}</Badge></li>)}</ul></CardContent></Card>
        </>
      )}
    </>
  );
}
