// Campaigns: create, configure, review, edit at any time, then ask the owner to approve one
// exact version. Each campaign has its own budget typed by the owner (no default, no global
// budget). Launch is LOCKED: no ad platform is connected in this build, so nothing is
// published and no money is spent.
import { useMemo, useState } from 'react';
import { Lock, Megaphone } from 'lucide-react';
import { errorText, useBi, useCore } from '@/core/react';
import {
  CAMPAIGN_PLATFORMS, CURRENCIES, OBJECTIVES, PLATFORM_NAMES, budgetSummary, emptySettings, formatMoney, parseMoney, readiness, settingsProblems,
  type Campaign, type CampaignSettings, type CampaignStage,
} from '@/core/campaigns';
import { PageHeader } from '@/components/common/PageHeader';
import { Field, Notice, Select } from '@/components/common/Kit';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';

type B = (en: string, ar: string) => string;

const STAGE_TEXT: Record<CampaignStage, [string, string]> = {
  draft: ['Draft', 'مسودة'],
  'in-review': ['Reviewed', 'تمت المراجعة'],
  'launch-requested': ['Waiting for owner approval', 'بانتظار موافقة المالك'],
  'approved-locked': ['Approved (launch locked)', 'موافق عليها (الإطلاق مقفل)'],
  rejected: ['Rejected by owner', 'رفضها المالك'],
};

const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

interface FormState { name: string; platform: string; objective: string; countries: string; cities: string; languages: string; ageMin: string; ageMax: string; genders: string; interests: string; notes: string; currency: string; daily: string; cap: string; start: string; end: string }

function toForm(s: CampaignSettings): FormState {
  const money = (m: number) => (m > 0 ? (m / 100).toFixed(2).replace(/\.00$/, '') : '');
  return {
    name: s.name, platform: s.platform, objective: s.objective, countries: s.market.countries.join(', '), cities: s.market.cities.join(', '), languages: s.market.languages.join(', '),
    ageMin: String(s.audience.ageMin), ageMax: String(s.audience.ageMax), genders: s.audience.genders, interests: s.audience.interests.join(', '), notes: s.audience.notes,
    currency: s.budget.currency, daily: money(s.budget.dailyMinor), cap: money(s.budget.totalCapMinor), start: s.budget.startDate, end: s.budget.endDate,
  };
}

function fromForm(f: FormState): CampaignSettings {
  const m = (t: string) => { const v = parseMoney(t); return Number.isNaN(v) ? 0 : v; };
  return {
    name: f.name, platform: f.platform as CampaignSettings['platform'], objective: f.objective as CampaignSettings['objective'],
    market: { countries: list(f.countries).map((c) => c.toUpperCase()), cities: list(f.cities), languages: list(f.languages) },
    audience: { ageMin: Number(f.ageMin), ageMax: Number(f.ageMax), genders: f.genders as CampaignSettings['audience']['genders'], interests: list(f.interests), notes: f.notes },
    budget: { currency: f.currency as CampaignSettings['budget']['currency'], dailyMinor: m(f.daily), totalCapMinor: m(f.cap), startDate: f.start, endDate: f.end },
  };
}

function BudgetLine({ s, b }: { s: CampaignSettings; b: B }) {
  const sum = budgetSummary(s.budget);
  const cur = s.budget.currency;
  if (!(s.budget.dailyMinor > 0) || !(s.budget.totalCapMinor > 0) || !(sum.days > 0)) {
    return <p className="text-xs text-muted-foreground" data-testid="budget-summary">{b('Type a daily budget, a total limit and dates to see the spending summary.', 'اكتب الميزانية اليومية والحد الإجمالي والتواريخ لرؤية ملخص الإنفاق.')}</p>;
  }
  return (
    <div className="rounded-md border p-3 text-sm" data-testid="budget-summary" dir="auto">
      <p>{b('Days', 'الأيام')}: <b dir="ltr">{sum.days}</b> · {b('Daily budget', 'الميزانية اليومية')}: <b dir="ltr">{formatMoney(s.budget.dailyMinor, cur)}</b></p>
      <p>{b('If it ran every day', 'إذا عملت كل يوم')}: <span dir="ltr">{formatMoney(sum.scheduledMinor, cur)}</span> · {b('Total spending limit', 'حد الإنفاق الإجمالي')}: <b dir="ltr">{formatMoney(s.budget.totalCapMinor, cur)}</b></p>
      <p>{b('Most it can ever spend', 'أقصى ما يمكن إنفاقه')}: <b dir="ltr" data-testid="budget-max">{formatMoney(sum.maxSpendMinor, cur)}</b></p>
      {sum.capBinds && <p className="mt-1 text-warn" data-testid="budget-cap-binds">{b(`The total limit stops spending after about ${sum.daysCovered} full days, before the end date.`, `الحد الإجمالي يوقف الإنفاق بعد نحو ${sum.daysCovered} يومًا كاملًا، قبل تاريخ الانتهاء.`)}</p>}
    </div>
  );
}

function CampaignForm({ initial, onSave, onCancel, b }: { initial: CampaignSettings; onSave: (s: CampaignSettings) => void; onCancel?: () => void; b: B }) {
  const [f, setF] = useState<FormState>(() => toForm(initial));
  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const settings = useMemo(() => fromForm(f), [f]);
  const problems = settingsProblems(settings);
  return (
    <form data-testid="campaign-form" className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave(settings); }}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={b('Campaign name', 'اسم الحملة')} htmlFor="c-name"><Input id="c-name" value={f.name} onChange={set('name')} maxLength={80} /></Field>
        <Field label={b('Advertising platform', 'منصة الإعلان')} htmlFor="c-platform"><Select id="c-platform" label={b('Advertising platform', 'منصة الإعلان')} value={f.platform} onChange={(v) => setF({ ...f, platform: v })} options={CAMPAIGN_PLATFORMS.map((p) => ({ value: p, label: PLATFORM_NAMES[p] }))} /></Field>
        <Field label={b('Objective', 'الهدف')} htmlFor="c-objective"><Select id="c-objective" label={b('Objective', 'الهدف')} value={f.objective} onChange={(v) => setF({ ...f, objective: v })} options={OBJECTIVES.map((o) => ({ value: o, label: o }))} /></Field>
      </div>
      <fieldset className="grid gap-3 sm:grid-cols-3">
        <legend className="mb-1 text-sm font-semibold">{b('Target market', 'السوق المستهدف')}</legend>
        <Field label={b('Countries (two-letter codes)', 'الدول (رمز من حرفين)')} htmlFor="c-countries" hint="EG, SA"><Input id="c-countries" value={f.countries} onChange={set('countries')} dir="ltr" /></Field>
        <Field label={b('Cities', 'المدن')} htmlFor="c-cities"><Input id="c-cities" value={f.cities} onChange={set('cities')} /></Field>
        <Field label={b('Languages', 'اللغات')} htmlFor="c-langs"><Input id="c-langs" value={f.languages} onChange={set('languages')} /></Field>
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-4">
        <legend className="mb-1 text-sm font-semibold">{b('Audience', 'الجمهور')}</legend>
        <Field label={b('Youngest age', 'أصغر عمر')} htmlFor="c-amin"><Input id="c-amin" type="number" min={13} max={65} value={f.ageMin} onChange={set('ageMin')} /></Field>
        <Field label={b('Oldest age', 'أكبر عمر')} htmlFor="c-amax"><Input id="c-amax" type="number" min={13} max={65} value={f.ageMax} onChange={set('ageMax')} /></Field>
        <Field label={b('Who to reach', 'من نصل إليه')} htmlFor="c-gender"><Select id="c-gender" label={b('Who to reach', 'من نصل إليه')} value={f.genders} onChange={(v) => setF({ ...f, genders: v })} options={[{ value: 'all', label: b('Everyone', 'الجميع') }, { value: 'female', label: b('Women', 'النساء') }, { value: 'male', label: b('Men', 'الرجال') }]} /></Field>
        <Field label={b('Interests', 'الاهتمامات')} htmlFor="c-int"><Input id="c-int" value={f.interests} onChange={set('interests')} /></Field>
      </fieldset>
      <Field label={b('Audience notes', 'ملاحظات عن الجمهور')} htmlFor="c-notes"><Textarea id="c-notes" value={f.notes} onChange={set('notes')} maxLength={500} rows={2} /></Field>
      <fieldset className="grid gap-3 sm:grid-cols-5">
        <legend className="mb-1 text-sm font-semibold">{b('Budget (you type it; there is no default)', 'الميزانية (تكتبها أنت؛ لا توجد قيمة افتراضية)')}</legend>
        <Field label={b('Currency', 'العملة')} htmlFor="c-cur"><Select id="c-cur" label={b('Currency', 'العملة')} value={f.currency} onChange={(v) => setF({ ...f, currency: v })} options={CURRENCIES.map((c) => ({ value: c, label: c }))} /></Field>
        <Field label={b('Daily budget', 'الميزانية اليومية')} htmlFor="c-daily"><Input id="c-daily" inputMode="decimal" value={f.daily} onChange={set('daily')} dir="ltr" placeholder="0.00" /></Field>
        <Field label={b('Total spending limit', 'حد الإنفاق الإجمالي')} htmlFor="c-cap"><Input id="c-cap" inputMode="decimal" value={f.cap} onChange={set('cap')} dir="ltr" placeholder="0.00" /></Field>
        <Field label={b('Start date', 'تاريخ البدء')} htmlFor="c-start"><Input id="c-start" type="date" value={f.start} onChange={set('start')} /></Field>
        <Field label={b('End date', 'تاريخ الانتهاء')} htmlFor="c-end"><Input id="c-end" type="date" value={f.end} onChange={set('end')} /></Field>
      </fieldset>
      <BudgetLine s={settings} b={b} />
      {problems.length > 0 && (
        <ul className="list-disc ps-5 text-xs text-muted-foreground" data-testid="campaign-problems" dir="ltr">
          {problems.map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}
      <div className="flex gap-2">
        <Button type="submit">{b('Save draft', 'حفظ المسودة')}</Button>
        {onCancel && <Button type="button" variant="outline" onClick={onCancel}>{b('Cancel', 'إلغاء')}</Button>}
      </div>
    </form>
  );
}

function CampaignCard({ c, b, onEdit, act }: { c: Campaign; b: B; onEdit: () => void; act: (fn: () => void) => void }) {
  const core = useCore();
  const ready = readiness(c);
  const owner = core.role() === 'owner';
  return (
    <Card data-testid={`campaign-${c.id}`}>
      <CardHeader className="pb-2">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base" dir="auto">
          {c.name}
          <Badge variant="secondary" data-testid="campaign-stage" data-stage={c.stage}>{b(...STAGE_TEXT[c.stage])}</Badge>
          <Badge variant="outline" dir="ltr">v{c.version}</Badge>
        </CardTitle>
        <CardDescription dir="ltr">{PLATFORM_NAMES[c.platform]} · {c.objective} · {c.market.countries.join(', ') || '—'}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <BudgetLine s={c} b={b} />
        <ul className="space-y-1 text-sm" data-testid="campaign-readiness">
          {ready.map((r) => <li key={r.id} data-ok={r.ok}>{r.ok ? '✓' : '✗'} {b(r.en, r.ar)}</li>)}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={onEdit}>{b('Edit', 'تعديل')}</Button>
          {['draft', 'rejected'].includes(c.stage) && <Button size="sm" onClick={() => act(() => core.submitCampaignForReview(c.id))}>{b('Review settings', 'مراجعة الإعدادات')}</Button>}
          {c.stage === 'in-review' && <Button size="sm" onClick={() => act(() => core.requestCampaignLaunch(c.id))}>{b('Ask owner to approve launch', 'طلب موافقة المالك على الإطلاق')}</Button>}
          {c.stage === 'launch-requested' && owner && c.approvalId && (
            <>
              <Button size="sm" onClick={() => act(() => core.decideApproval(c.approvalId!, 'approved-recorded'))}>{b('Approve this version (owner)', 'الموافقة على هذه النسخة (المالك)')}</Button>
              <Button size="sm" variant="outline" onClick={() => act(() => core.decideApproval(c.approvalId!, 'rejected'))}>{b('Reject', 'رفض')}</Button>
            </>
          )}
          <Button size="sm" variant="outline" data-testid="campaign-launch" onClick={() => act(() => core.launchCampaign(c.id))}>
            <Lock className="me-1 h-3.5 w-3.5" aria-hidden="true" />{b('Launch (locked)', 'إطلاق (مقفل)')}
          </Button>
          {owner && <Button size="sm" variant="ghost" onClick={() => act(() => core.deleteCampaign(c.id))}>{b('Delete', 'حذف')}</Button>}
        </div>
        <details className="text-xs text-muted-foreground">
          <summary>{b('History', 'السجل')}</summary>
          <ul className="mt-1 space-y-0.5" dir="ltr">{c.history.map((h, i) => <li key={i}>{h.at.slice(0, 16).replace('T', ' ')} · v{h.version} · {h.action} · {h.by}{h.detail ? ` · ${h.detail}` : ''}</li>)}</ul>
        </details>
      </CardContent>
    </Card>
  );
}

export default function Campaigns() {
  const b = useBi();
  const core = useCore();
  const project = core.activeProject();
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [message, setMessage] = useState<{ tone: 'info' | 'bad'; text: string } | null>(null);
  const campaigns = project ? core.campaigns() : [];
  const act = (fn: () => void) => { try { fn(); setMessage(null); } catch (e) { setMessage({ tone: 'bad', text: errorText(e, b) }); } };
  const editingCampaign = editing && editing !== 'new' ? core.campaign(editing) : null;

  return (
    <div className="space-y-6">
      <PageHeader title={b('Campaigns', 'الحملات')} description={b('Create a campaign, set its own budget, review it, and ask the owner to approve one exact version.', 'أنشئ حملة، وحدد ميزانيتها الخاصة، وراجعها، واطلب موافقة المالك على نسخة محددة.')} />
      <Notice tone="warn" className="flex items-start gap-2">
        <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span data-testid="campaign-lock">{b('Launch is LOCKED. No ad platform is connected, so nothing is published and no money is spent. An approval only records the owner\'s decision for one version; any edit withdraws it.',
          'الإطلاق مقفل. لا توجد منصة إعلانات متصلة، فلا يُنشر شيء ولا يُنفق مال. الموافقة تسجّل قرار المالك لنسخة واحدة فقط، وأي تعديل يلغيها.')}</span>
      </Notice>
      {!project ? <Notice>{b('Choose or create a project first.', 'اختر مشروعًا أو أنشئ واحدًا أولًا.')}</Notice> : (
        <>
          {message && <div role="alert" data-testid="campaign-message" className="rounded-md border border-bad/30 bg-bad/5 p-3 text-sm" dir="auto">{message.text}</div>}
          {editing ? (
            <Card>
              <CardHeader><CardTitle className="text-base">{editingCampaign ? b('Edit campaign', 'تعديل الحملة') : b('New campaign', 'حملة جديدة')}</CardTitle></CardHeader>
              <CardContent>
                <CampaignForm key={editing} b={b} initial={editingCampaign ?? emptySettings()} onCancel={() => setEditing(null)}
                  onSave={(s) => act(() => { if (editingCampaign) core.updateCampaign(editingCampaign.id, s); else core.createCampaign(s); setEditing(null); })} />
              </CardContent>
            </Card>
          ) : (
            <Button onClick={() => setEditing('new')} data-testid="campaign-new"><Megaphone className="me-1 h-4 w-4" aria-hidden="true" />{b('New campaign', 'حملة جديدة')}</Button>
          )}
          {campaigns.length === 0 && !editing && <p className="text-sm text-muted-foreground" data-testid="campaigns-empty">{b('No campaigns in this project yet.', 'لا توجد حملات في هذا المشروع بعد.')}</p>}
          <div className="space-y-4">{campaigns.map((c) => <CampaignCard key={c.id} c={c} b={b} onEdit={() => setEditing(c.id)} act={act} />)}</div>
        </>
      )}
    </div>
  );
}
