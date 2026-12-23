import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Eraser, Loader2, Lock, Play, X } from 'lucide-react';
import type { AudienceResearch, ResultKind, ResearchInput } from '@/api/types';
import { DEMO_INPUT } from '@/api/mock/demo-inputs';
import { validateResearchInput } from '@/api/mock/logic';
import { useRunResearch } from '@/hooks/useApi';
import { useI18n } from '@/lib/i18n';
import { PageHeader, SectionTitle } from '@/components/common/PageHeader';
import { ErrorState, EmptyState } from '@/components/common/States';
import { FindingList, WarningList } from '@/components/common/Findings';
import { ConfidenceBadge } from '@/components/common/EvidenceLabel';
import { SimulatedBadge } from '@/components/common/Simulated';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, Textarea } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';

type Form = Omit<ResearchInput, 'geography'> & { geographyText: string; context: string };
const toForm = (i: ResearchInput): Form => ({ product: i.product, objective: i.objective, market: i.market, context: i.context ?? '', geographyText: i.geography.join(', ') });
const toInput = (f: Form): ResearchInput => ({
  product: f.product.trim(), objective: f.objective.trim(), market: f.market.trim(),
  geography: f.geographyText.split(/[\n,;،]+/).map((s) => s.trim()).filter(Boolean),
  ...(f.context.trim() ? { context: f.context.trim() } : {}),
});

function Result({ doc, kind }: { doc: AudienceResearch; kind?: ResultKind }) {
  const { t, formatDate } = useI18n();
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>{t('research.resultTitle')}</CardTitle>
          <SimulatedBadge kind={kind} />
          <span className="text-xs text-muted-foreground">{formatDate(doc.generatedAt, { dateStyle: 'medium', timeStyle: 'short' })}</span>
        </div>
        <CardDescription dir="auto">{doc.marketOverview.summary}</CardDescription>
        <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-muted-foreground">
          {t('research.overall')}: <ConfidenceBadge value={doc.overall.confidence} /> <span dir="auto">· {doc.overall.rationale}</span>
        </div>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="overview">
          <TabsList>
            <TabsTrigger value="overview">{t('research.tabs.overview')}</TabsTrigger>
            <TabsTrigger value="segments">{t('research.tabs.segments')} <Badge variant="muted">{doc.segments.length}</Badge></TabsTrigger>
            <TabsTrigger value="tests">{t('research.tabs.tests')}</TabsTrigger>
            <TabsTrigger value="sources">{t('research.tabs.sources')}</TabsTrigger>
            <TabsTrigger value="rejected">{t('research.tabs.rejected')} <Badge variant="muted">{doc.rejected.length}</Badge></TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="space-y-4">
            <WarningList items={doc.warnings} />
            <FindingList findings={doc.marketOverview.findings} sources={doc.sources} />
          </TabsContent>
          <TabsContent value="segments"><FindingList findings={doc.segments} sources={doc.sources} /></TabsContent>
          <TabsContent value="tests">
            <ul className="grid gap-3 lg:grid-cols-2">
              {doc.testingRecommendations.map((r) => (
                <li key={r.id} className="rounded-lg border p-4 text-sm">
                  <div className="mb-2 flex flex-wrap gap-2"><Badge variant="warn">{t('common.needsApproval')}</Badge><ConfidenceBadge value={r.confidence} /></div>
                  <p className="font-medium" dir="auto">{r.hypothesis}</p>
                  <p className="mt-2 text-muted-foreground" dir="auto"><span className="font-medium text-foreground/80">{t('research.test')}: </span>{r.test}</p>
                  <p className="mt-1 text-muted-foreground" dir="auto"><span className="font-medium text-foreground/80">{t('research.stopRule')}: </span>{r.stopRule}</p>
                </li>
              ))}
            </ul>
          </TabsContent>
          <TabsContent value="sources">
            <ul className="divide-y rounded-lg border">
              {doc.sources.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-2 p-3 text-sm">
                  <Badge variant="outline" dir="ltr">{s.id}</Badge>
                  <Badge variant="muted">{t(`sourceKinds.${s.kind}`)}</Badge>
                  <span className="min-w-0 flex-1" dir="auto">{s.title} · <span className="text-muted-foreground">{s.publisher}</span></span>
                  {s.url && <span className="text-xs text-muted-foreground" dir="ltr">{s.url}</span>}
                  <span className="text-xs text-muted-foreground">{formatDate(s.retrievedAt)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">{t('research.sourcesNote')}</p>
          </TabsContent>
          <TabsContent value="rejected">
            {doc.rejected.length ? (
              <ul className="space-y-2 text-sm">{doc.rejected.map((r, i) => <li key={i} className="rounded-lg border border-bad/30 bg-bad/5 p-3" dir="ltr">{r.section} {r.id}: {r.reason}</li>)}</ul>
            ) : <p className="text-sm text-muted-foreground">{t('common.none')}</p>}
          </TabsContent>
        </Tabs>
        <div className="mt-6 flex flex-wrap gap-2">
          <Button asChild variant="outline"><Link to="/audience">{t('research.openAudience')} <ArrowRight className="rtl:rotate-180" /></Link></Button>
          <Button asChild variant="outline"><Link to="/planning">{t('research.openPlanning')} <ArrowRight className="rtl:rotate-180" /></Link></Button>
        </div>
      </CardContent>
    </Card>
  );
}

export default function Research() {
  const { t } = useI18n();
  const [form, setForm] = useState<Form>(() => toForm(DEMO_INPUT));
  const [problems, setProblems] = useState<string[]>([]);
  const run = useRunResearch();

  const set = (key: keyof Form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const field = (key: string) => problems.some((p) => p.startsWith(key) || p.startsWith('input:'));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const input = toInput(form);
    const found = validateResearchInput(input);
    setProblems(found);
    if (!found.length) run.mutate(input);
  };

  const geography = toInput(form).geography;

  return (
    <>
      <PageHeader title={t('research.title')} description={t('research.subtitle')} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,420px)_1fr]">
        <Card className="h-fit xl:sticky xl:top-24">
          <CardHeader>
            <CardTitle>{t('research.brief')}</CardTitle>
            <CardDescription>{t('research.briefBody')}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={submit} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <Label htmlFor="product">{t('research.product')}</Label>
                <Input id="product" value={form.product} onChange={set('product')} maxLength={500} aria-invalid={field('product')} dir="auto" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="objective">{t('research.objective')}</Label>
                <Input id="objective" value={form.objective} onChange={set('objective')} maxLength={500} aria-invalid={field('objective')} dir="auto" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="market">{t('research.market')}</Label>
                <Input id="market" value={form.market} onChange={set('market')} maxLength={500} aria-invalid={field('market')} dir="auto" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="geography">{t('research.geography')}</Label>
                <Input id="geography" value={form.geographyText} onChange={set('geographyText')} aria-invalid={field('geography')} aria-describedby="geo-hint" dir="auto" />
                <p id="geo-hint" className="text-xs text-muted-foreground">{t('research.geographyHint')}</p>
                {geography.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">{geography.map((g) => <Badge key={g} variant="secondary">{g}</Badge>)}</div>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="context">{t('research.context')}</Label>
                <Textarea id="context" value={form.context} onChange={set('context')} maxLength={2000} rows={3} dir="auto" />
                <p className="text-xs text-muted-foreground">{t('research.noPersonalData')}</p>
              </div>
              {problems.length > 0 && (
                <div role="alert" className="rounded-md border border-bad/30 bg-bad/5 p-3 text-xs text-bad">
                  <p className="mb-1 font-semibold">{t('research.fix')}</p>
                  <ul className="list-disc space-y-0.5 ps-4" dir="ltr">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={run.isPending}>{run.isPending ? <Loader2 className="animate-spin" /> : <Play className="rtl:rotate-180" />}{t('research.run')}</Button>
                <Button type="button" variant="ghost" onClick={() => { setForm(toForm(DEMO_INPUT)); setProblems([]); }}><Eraser />{t('research.sample')}</Button>
                <Button type="button" variant="ghost" onClick={() => { setForm({ product: '', objective: '', market: '', geographyText: '', context: '' }); setProblems([]); run.reset(); }}><X />{t('common.clear')}</Button>
              </div>
              <p className="flex items-start gap-2 rounded-md bg-muted/60 p-3 text-xs text-muted-foreground">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />{t('research.lockedNote')}
              </p>
            </form>
          </CardContent>
        </Card>

        <div className="min-w-0">
          <SectionTitle>{t('research.result')}</SectionTitle>
          {run.isPending && (
            <div role="status" className="space-y-3"><span className="sr-only">{t('states.loading')}</span><Skeleton className="h-28" /><Skeleton className="h-64" /></div>
          )}
          {run.isError && <ErrorState error={run.error} onRetry={() => run.mutate(toInput(form))} />}
          {run.isSuccess && <Result doc={run.data.data} kind={run.data.kind} />}
          {run.isIdle && <EmptyState title={t('research.idleTitle')} description={t('research.idleBody')} />}
        </div>
      </div>
    </>
  );
}
