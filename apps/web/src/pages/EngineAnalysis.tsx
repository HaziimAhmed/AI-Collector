// Engine analysis: the first real marketing workflow. The owner's own exports
// (an Ads Manager CSV and a lead outcomes file) are analysed by the engine's own
// functions through the local bridge. Nothing is saved: results live in this
// page's memory only and disappear on reload. Nothing is live, published,
// changed or spent; every suggestion needs the owner's approval for that exact action.
import { useState, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Download, FileUp, Loader2 } from 'lucide-react';
import { bridge, type AnalyzeRoute } from '@/api/bridge/bridgeClient';
import { ApiError } from '@/api/client';
import { SAMPLES } from '@/api/engine-samples';
import { COMPETITOR_INPUT, generateLeads } from '@/api/mock/demo-inputs';
import type { AudiencePlan, CompetitorAnalysis, LeadQuality, Recommendations, Report } from '@/api/types';
import { useBi } from '@/core/react';
import { PageHeader } from '@/components/common/PageHeader';
import { Notice } from '@/components/common/Kit';
import { ErrorNotice } from '@/components/common/States';
import { BridgeDown, EngineDataBadge, useBridgeState } from '@/components/bridge/BridgeParts';
import { EngineProjectPicker, SaveResult } from '@/components/bridge/EngineStore';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Label, Textarea } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

/** The bridge limit for export routes (1 MB) and for the others (64 KB). */
export const LARGE_LIMIT = 1024 * 1024;
export const SMALL_LIMIT = 64 * 1024;

interface PerfRow {
  campaign: string; adset: string; ad?: string; kind?: string; spend: number | null; results: number | null;
  impressions: number | null; clicks: number | null; reach: number | null;
  cpr?: number | null; ctr?: number | null; frequency?: number | null;
  suggestion: { action: string; reason: string }; warnings: string[];
}
export interface PerformanceView {
  type: 'ai-collector-app-performance-view'; version: 1; currency: string; rows: PerfRow[];
  totals: { spend: number | null }; byKind?: { kind: string; results: number | null }[]; targetCost: number | null;
}

/** Invented example files (never real business data). */
export const EXAMPLE_ADS_CSV = [
  'Campaign name,Ad set name,Amount spent (EGP),Results,Result type,Impressions,Link clicks,Reach',
  'Invented launch,Set A - interest,300,12,Leads,20000,300,9000',
  'Invented launch,Set B - broad,500,0,Leads,30000,150,10000',
  'Invented launch,Set C - lookalike,220,4,Leads,15000,210,7000',
].join('\n');
export function exampleLeadsCsv() {
  const head = 'id,adSet,receivedAt,outcome,budgetFit,timeline';
  return [head, ...generateLeads().map((l) => [l.id, l.adSet, l.receivedAt, l.outcome, l.answers.budgetFit, l.answers.timeline].join(','))].join('\n');
}

const bytes = (s: string) => new TextEncoder().encode(s).length;
const strip = ({ suggestion: _s, warnings: _w, ...row }: PerfRow) => row;

/** One bridge call with the size check done before sending. */
function useAnalyze<T>(route: AnalyzeRoute, limit: number) {
  return useMutation({
    mutationFn: async (body: unknown) => {
      if (bytes(JSON.stringify(body)) > limit) throw new ApiError(`Larger than the bridge limit (${Math.round(limit / 1024)} KB). Nothing was sent.`, 'invalid-input');
      return (await bridge.analyze(route, body)).data.result as T;
    },
  });
}

function Problem({ error }: { error: unknown }) {
  const b = useBi();
  return <ErrorNotice error={error} fallback={b('The engine call failed.', 'فشل استدعاء المحرك.')} />;
}

function FileField({ id, label, value, onChange, example, placeholder }: { id: string; label: string; value: string; onChange: (v: string) => void; example: () => string; placeholder: string }) {
  const b = useBi();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor={id}>{label}</Label>
        <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-muted">
          <FileUp className="h-3.5 w-3.5" />{b('Choose file', 'اختر ملفًا')}
          <input type="file" accept=".csv,.json,.txt" className="sr-only" data-testid={`${id}-file`}
            onChange={async (e) => { const f = e.target.files?.[0]; if (f) onChange(await f.text()); }} />
        </label>
        <Button variant="outline" size="sm" onClick={() => onChange(example())}>{b('Load invented example', 'حمّل مثالًا مُختلقًا')}</Button>
      </div>
      <Textarea id={id} dir="ltr" className="min-h-28 font-mono text-xs" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </div>
  );
}

/** The research document as imported (it already passed the engine's plan check). */
const safeJson = (text: string): unknown => { try { return JSON.parse(text); } catch { return null; } };

function Step({ n, title, children, testid }: { n: number; title: string; children: ReactNode; testid: string }) {
  return (
    <Card data-testid={testid}>
      <CardHeader><CardTitle className="flex flex-wrap items-center gap-2"><Badge variant="muted">{n}</Badge>{title} <EngineDataBadge /></CardTitle></CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  );
}

const actionTone = (a: string) => (a === 'stop' ? 'bad' : a === 'fix' ? 'warn' : a === 'keep' ? 'good' : 'muted') as 'bad' | 'warn' | 'good' | 'muted';
const money = (n: number | null | undefined, c: string) => (n === null || n === undefined ? '—' : `${Math.round(n * 100) / 100} ${c}`.trim());
const pct = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${Math.round(n * 100)}%`);

/** Spend per ad set from the ads analysis, for ad sets that count lead results. */
export function leadSpendByAdSet(rows: PerfRow[], adSets: Set<string>): { adSet: string; amount: number }[] {
  const sums = new Map<string, number>();
  for (const r of rows) {
    if (r.kind !== 'lead' || r.spend === null || !r.adset || !adSets.has(r.adset)) continue;
    sums.set(r.adset, (sums.get(r.adset) ?? 0) + r.spend);
  }
  return [...sums].slice(0, 200).map(([adSet, amount]) => ({ adSet, amount: Math.round(amount * 100) / 100 }));
}

/** The adSet values in a leads CSV (simple read: names with commas are skipped). */
export function adSetsInLeads(csv: string): Set<string> {
  const [head = '', ...lines] = csv.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  const col = head.split(',').map((h) => h.trim()).indexOf('adSet');
  return new Set(col < 0 ? [] : lines.map((l) => l.split(',')[col]?.trim().replace(/^"|"$/g, '') ?? '').filter(Boolean));
}

function parseJson(text: string): unknown {
  try { return JSON.parse(text); } catch { throw new ApiError('This is not valid JSON. Nothing was sent.', 'invalid-input'); }
}

export default function EngineAnalysis() {
  const b = useBi();
  const { query, state, connected } = useBridgeState();
  const [adsCsv, setAdsCsv] = useState('');
  const [target, setTarget] = useState('');
  const [leadsCsv, setLeadsCsv] = useState('');
  const [useAdSpend, setUseAdSpend] = useState(true);
  const [researchText, setResearchText] = useState('');
  const [competitorText, setCompetitorText] = useState('');

  const perf = useAnalyze<PerformanceView>('/analyze/performance', LARGE_LIMIT);
  const leads = useAnalyze<LeadQuality>('/analyze/leads', LARGE_LIMIT);
  const plan = useAnalyze<AudiencePlan>('/plan/audience', LARGE_LIMIT);
  const comp = useAnalyze<CompetitorAnalysis>('/analyze/competitors', SMALL_LIMIT);
  const recs = useAnalyze<Recommendations>('/recommend', LARGE_LIMIT);
  const report = useAnalyze<Report>('/report', LARGE_LIMIT);

  const [planError, setPlanError] = useState<unknown>(null);
  const [compError, setCompError] = useState<unknown>(null);
  const targetCost = target.trim() ? Number(target) : undefined;
  const targetBad = targetCost !== undefined && !(targetCost > 0);
  const adSpend = perf.data && useAdSpend ? leadSpendByAdSet(perf.data.rows, adSetsInLeads(leadsCsv)) : [];
  const showCpq = (leads.data?.adSets ?? []).some((s) => s.costPerQualified !== null);
  const runPlan = () => {
    try { plan.mutate({ research: parseJson(researchText), ...(targetCost ? { targetCost } : {}) }); } catch (e) { plan.reset(); setPlanError(e); }
  };
  const runComp = () => {
    try { comp.mutate(parseJson(competitorText)); } catch (e) { comp.reset(); setCompError(e); }
  };
  const recBody = () => ({
    ...(perf.data ? { adRows: perf.data.rows.map(strip) } : {}),
    ...(leads.data ? { leadQuality: leads.data } : {}),
    ...(plan.data ? { plan: plan.data } : {}),
    ...(targetCost ? { targetCost } : {}),
  });
  const reportBody = () => ({
    title: 'AI-Collector analysis (owner review)',
    parts: { ...(plan.data ? { plan: plan.data } : {}), ...(comp.data ? { competitors: comp.data } : {}), ...(leads.data ? { leadQuality: leads.data } : {}), ...(recs.data ? { recommendations: recs.data } : {}) },
  });
  const download = () => {
    if (!report.data) return;
    const url = URL.createObjectURL(new Blob([report.data.markdown], { type: 'text/markdown' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'ai-collector-report.md'; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <PageHeader simulated={false} title={b('Engine analysis', 'تحليل المحرك')}
        description={b('Analyse your own exports with the engine on this computer. Results stay on this page until you press Save, which stores that one result in your chosen engine project (a local file). Nothing is sent outside this computer and nothing is live. Every suggestion needs your approval for that exact action.', 'حلّل ملفاتك بالمحرك على هذا الجهاز. تبقى النتائج في هذه الصفحة حتى تضغط حفظ، فتُخزَّن تلك النتيجة وحدها في مشروع المحرك الذي اخترته (ملف محلي). لا يُرسل شيء خارج هذا الجهاز ولا شيء مباشر. كل اقتراح يحتاج موافقتك على ذلك الإجراء بعينه.')} />
      {!connected ? <BridgeDown state={state} error={query.error} onRetry={() => query.refetch()} /> : (
        <div className="space-y-6">
          <EngineProjectPicker />
          <Notice>{b('Remove names, phone numbers and e-mail addresses before you load a file, including from campaign, ad set and ad names. The engine refuses lead files and saved results that contain phone numbers or e-mails, but it cannot recognise a person\'s name: remove names yourself.', 'احذف الأسماء وأرقام الهواتف والبريد الإلكتروني قبل تحميل أي ملف، بما في ذلك أسماء الحملات والمجموعات والإعلانات. يرفض المحرك ملفات العملاء والنتائج المحفوظة التي تحتوي أرقام هواتف أو بريدًا إلكترونيًا، لكنه لا يتعرف على أسماء الأشخاص: احذفها بنفسك.')}</Notice>
          <p className="text-sm text-muted-foreground" data-testid="template-links">
            {b('Example files with invented data:', 'ملفات أمثلة ببيانات مخترعة:')}{' '}
            <a className="underline" href={`${import.meta.env.BASE_URL}templates/ads-manager-template.csv`} download>{b('Ads Manager export', 'تصدير مدير الإعلانات')}</a>{' · '}
            <a className="underline" href={`${import.meta.env.BASE_URL}templates/leads-template.csv`} download>{b('Lead outcomes', 'نتائج العملاء المحتملين')}</a>
          </p>

          <Step n={1} title={b('Ads performance (Ads Manager export)', 'أداء الإعلانات (ملف مدير الإعلانات)')} testid="step-performance">
            <FileField id="ads-csv" label={b('Ads Manager CSV export', 'ملف CSV من مدير الإعلانات')} value={adsCsv} onChange={(v) => { setAdsCsv(v); perf.reset(); }} example={() => EXAMPLE_ADS_CSV} placeholder="Campaign name,Ad set name,Amount spent (EGP),Results,…" />
            <div className="flex flex-wrap items-end gap-3">
              <div><Label htmlFor="target-cost">{b('Target cost per result (optional)', 'التكلفة المستهدفة لكل نتيجة (اختياري)')}</Label>
                <Input id="target-cost" inputMode="decimal" className="w-40" value={target} onChange={(e) => setTarget(e.target.value)} /></div>
              <Button disabled={!adsCsv.trim() || targetBad || perf.isPending} onClick={() => perf.mutate({ csv: adsCsv, ...(targetCost ? { targetCost } : {}) })}>
                {perf.isPending && <Loader2 className="animate-spin" />}{b('Analyse with the engine', 'حلّل بالمحرك')}</Button>
            </div>
            {targetBad && <p role="alert" className="text-sm text-bad">{b('The target cost must be a positive number.', 'يجب أن تكون التكلفة المستهدفة رقمًا موجبًا.')}</p>}
            <Problem error={perf.error} />
            {perf.data && (
              <div className="space-y-2" data-testid="performance-result">
                {perf.data.targetCost === null && <div data-testid="no-target-hint"><Notice>{b('No target cost was given, so there are no Keep, Fix, Stop or Wait suggestions. Enter your target cost per result above and analyse again.', 'لم تُدخل تكلفة مستهدفة، لذلك لا توجد اقتراحات إبقاء أو إصلاح أو إيقاف أو انتظار. أدخل التكلفة المستهدفة لكل نتيجة بالأعلى وحلّل مرة أخرى.')}</Notice></div>}
                <p className="text-sm">{b('Total spend', 'إجمالي الإنفاق')}: <strong>{money(perf.data.totals.spend, perf.data.currency)}</strong> · {b('Results', 'النتائج')}: <strong>{(perf.data.byKind ?? []).map((k) => `${k.results ?? '—'} ${k.kind}`).join(' · ') || '—'}</strong></p>
                <div className="overflow-x-auto"><Table>
                  <TableHeader><TableRow><TableHead>{b('Ad set', 'المجموعة')}</TableHead><TableHead className="text-end">{b('Spend', 'الإنفاق')}</TableHead><TableHead className="text-end">{b('Results', 'النتائج')}</TableHead><TableHead className="text-end">{b('Cost per result', 'التكلفة لكل نتيجة')}</TableHead><TableHead>{b('Engine advice', 'نصيحة المحرك')}</TableHead></TableRow></TableHeader>
                  <TableBody>{perf.data.rows.map((r, i) => (
                    <TableRow key={`${r.adset}-${i}`}>
                      <TableCell className="font-medium" dir="auto">{r.adset || r.campaign}{r.ad ? <span className="block text-xs font-normal text-muted-foreground">{r.ad}</span> : null}</TableCell>
                      <TableCell className="text-end tabular-nums">{money(r.spend, perf.data!.currency)}</TableCell>
                      <TableCell className="text-end tabular-nums">{r.results ?? '—'}</TableCell>
                      <TableCell className="text-end tabular-nums">{money(r.cpr, perf.data!.currency)}</TableCell>
                      <TableCell><div className="flex flex-wrap items-center gap-1.5"><Badge variant={actionTone(r.suggestion.action)} data-testid="perf-action">{r.suggestion.action}</Badge><span className="text-xs text-muted-foreground" dir="ltr">{r.suggestion.reason}</span>
                        {r.warnings.map((w) => <Badge key={w} variant="warn" dir="ltr">{w}</Badge>)}</div></TableCell>
                    </TableRow>))}</TableBody>
                </Table></div>
                <SaveResult title={b('Ads performance', 'أداء الإعلانات')} result={perf.data} testid="save-performance" />
              </div>
            )}
          </Step>

          <Step n={2} title={b('Lead quality (lead outcomes file)', 'جودة العملاء المحتملين (ملف النتائج)')} testid="step-leads">
            <FileField id="leads-csv" label={b('Lead outcomes CSV: id, adSet, receivedAt, outcome, budgetFit, timeline', 'ملف CSV: id, adSet, receivedAt, outcome, budgetFit, timeline')} value={leadsCsv} onChange={(v) => { setLeadsCsv(v); leads.reset(); }} example={exampleLeadsCsv} placeholder="id,adSet,receivedAt,outcome,budgetFit,timeline" />
            <Button disabled={!leadsCsv.trim() || leads.isPending} onClick={() => leads.mutate({ csv: leadsCsv, ...(adSpend.length ? { spend: adSpend } : {}) })}>{leads.isPending && <Loader2 className="animate-spin" />}{b('Analyse with the engine', 'حلّل بالمحرك')}</Button>
            {perf.data && (
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={useAdSpend} onChange={(e) => { setUseAdSpend(e.target.checked); leads.reset(); }} data-testid="use-ad-spend" />
                {b('Use the spend from step 1 to show cost per qualified lead (ad set names must match).', 'استخدم الإنفاق من الخطوة 1 لعرض تكلفة العميل المؤهل (يجب أن تتطابق أسماء المجموعات).')}</label>
            )}
            <Problem error={leads.error} />
            {leads.data && (
              <div className="space-y-2" data-testid="leads-result">
                <p className="text-sm">{b('Leads', 'العملاء')}: <strong>{leads.data.overall.total}</strong> · {b('Qualified rate', 'نسبة المؤهلين')}: <strong>{pct(leads.data.overall.qualifiedRate)}</strong></p>
                <div className="overflow-x-auto"><Table>
                  <TableHeader><TableRow><TableHead>{b('Ad set', 'المجموعة')}</TableHead><TableHead className="text-end">{b('Leads', 'العملاء')}</TableHead><TableHead className="text-end">{b('Qualified rate', 'نسبة المؤهلين')}</TableHead>{showCpq && <TableHead className="text-end">{b('Cost per qualified', 'تكلفة المؤهل')}</TableHead>}<TableHead>{b('Engine verdict', 'حكم المحرك')}</TableHead></TableRow></TableHeader>
                  <TableBody>{leads.data.adSets.map((s) => (
                    <TableRow key={s.adSet}><TableCell dir="auto">{s.adSet}</TableCell><TableCell className="text-end tabular-nums">{s.total}</TableCell><TableCell className="text-end tabular-nums">{pct(s.qualifiedRate)}</TableCell>{showCpq && <TableCell className="text-end tabular-nums" data-testid="cpq">{money(s.costPerQualified, perf.data?.currency ?? '')}</TableCell>}<TableCell><Badge variant="outline">{s.verdict}</Badge></TableCell></TableRow>))}</TableBody>
                </Table></div>
                {leads.data.warnings.length > 0 && <Notice tone="warn"><ul className="list-disc ps-5" dir="ltr">{leads.data.warnings.map((w) => <li key={w}>{w}</li>)}</ul></Notice>}
                <SaveResult title={b('Lead quality', 'جودة العملاء')} result={leads.data} testid="save-leads" />
              </div>
            )}
          </Step>

          <Step n={3} title={b('Audience plan and competitors (optional)', 'خطة الجمهور والمنافسون (اختياري)')} testid="step-plan">
            <p className="text-sm text-muted-foreground">{b('New audience research needs Stage 2, which is locked. You can import a research document you already have; the engine checks it before planning.', 'بحث الجمهور الجديد يحتاج المرحلة 2 وهي مقفلة. يمكنك استيراد مستند بحث لديك بالفعل؛ يفحصه المحرك قبل التخطيط.')}</p>
            <FileField id="research-json" label={b('Research document (JSON)', 'مستند البحث (JSON)')} value={researchText} onChange={(v) => { setResearchText(v); plan.reset(); setPlanError(null); }} example={() => JSON.stringify(SAMPLES.research.data, null, 2)} placeholder='{ "type": "ai-collector-audience-research", … }' />
            <Button disabled={!researchText.trim() || targetBad || plan.isPending} onClick={runPlan}>{plan.isPending && <Loader2 className="animate-spin" />}{b('Plan audience tests', 'خطط اختبارات الجمهور')}</Button>
            <Problem error={planError ?? plan.error} />
            {plan.data && <p className="text-sm" data-testid="plan-result">{b('Proposed ad sets', 'المجموعات المقترحة')}: <strong>{plan.data.adSets.length}</strong> · {plan.data.adSets.map((s) => s.name).join(' · ')}</p>}
            {plan.data && <SaveResult title={b('Research document (imported)', 'مستند البحث (مستورد)')} result={safeJson(researchText)} testid="save-research" />}
            <FileField id="competitor-json" label={b('Competitor observations (JSON)', 'ملاحظات المنافسين (JSON)')} value={competitorText} onChange={(v) => { setCompetitorText(v); comp.reset(); setCompError(null); }} example={() => JSON.stringify(COMPETITOR_INPUT, null, 2)} placeholder='{ "ownThemes": […], "competitors": […] }' />
            <Button disabled={!competitorText.trim() || comp.isPending} onClick={runComp}>{comp.isPending && <Loader2 className="animate-spin" />}{b('Analyse competitors', 'حلّل المنافسين')}</Button>
            <Problem error={compError ?? comp.error} />
            {comp.data && <p className="text-sm" data-testid="competitors-result">{b('Competitors analysed', 'المنافسون المحللون')}: <strong>{comp.data.competitors.length}</strong> · {b('coverage', 'التغطية')}: {comp.data.coverage}</p>}
            {comp.data && <SaveResult title={b('Competitor analysis', 'تحليل المنافسين')} result={comp.data} testid="save-competitors" />}
          </Step>

          <Step n={4} title={b('Recommendations and report', 'التوصيات والتقرير')} testid="step-report">
            <Button disabled={(!perf.data && !leads.data && !plan.data) || recs.isPending} onClick={() => recs.mutate(recBody())}>{recs.isPending && <Loader2 className="animate-spin" />}{b('Build recommendations', 'ابنِ التوصيات')}</Button>
            <Problem error={recs.error} />
            {recs.data && (
              <div className="space-y-2" data-testid="recs-result">
                <Notice tone="warn">{recs.data.approval.note}</Notice>
                <ul className="space-y-1 text-sm">{recs.data.recommendations.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2"><Badge variant={actionTone(r.type)}>{r.type}</Badge><span dir="auto">{r.subject}</span><span className="text-xs text-muted-foreground" dir="auto">{r.basis.find((x) => x.fact === 'blocker')?.value as string ?? r.why}</span><Badge variant="outline">{r.confidence}</Badge></li>))}</ul>
                <SaveResult title={b('Recommendations', 'التوصيات')} result={recs.data} testid="save-recs" />
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={(!recs.data && !leads.data && !plan.data && !comp.data) || report.isPending} onClick={() => report.mutate(reportBody())}>{report.isPending && <Loader2 className="animate-spin" />}{b('Build report', 'ابنِ التقرير')}</Button>
              {report.data && <Button variant="outline" onClick={download}><Download />{b('Download report (Markdown)', 'نزّل التقرير (Markdown)')}</Button>}
            </div>
            <Problem error={report.error} />
            {report.data && (
              <div data-testid="report-result" className="space-y-1">
                {report.data.missingSections.length > 0 && <p className="text-xs text-muted-foreground" dir="ltr">{b('Missing sections', 'أقسام ناقصة')}: {report.data.missingSections.join(', ')}</p>}
                <pre className="max-h-80 overflow-auto rounded-md border bg-muted/40 p-3 text-xs" dir="ltr">{report.data.markdown}</pre>
                <SaveResult title={b('Report', 'التقرير')} result={report.data} testid="save-report" />
              </div>
            )}
          </Step>
        </div>
      )}
    </>
  );
}
