import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Download, FileText, History as HistoryIcon, TriangleAlert } from 'lucide-react';
import { EVIDENCE_LABELS, type ResearchRun } from '@/api/types';
import { useRun, useRuns } from '@/hooks/useApi';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, QueryView } from '@/components/common/States';
import { DecisionBadge } from '@/components/common/Decision';
import { LABEL_STYLE } from '@/components/common/EvidenceLabel';
import { SimulatedBadge } from '@/components/common/Simulated';
import { Markdown } from '@/components/common/Markdown';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

function LabelBar({ run }: { run: ResearchRun }) {
  const total = EVIDENCE_LABELS.reduce((a, l) => a + run.findingsByLabel[l], 0);
  if (!total) return <span className="text-xs text-muted-foreground">-</span>;
  return (
    <div className="flex h-2 w-32 gap-[2px] overflow-hidden rounded-full" title={EVIDENCE_LABELS.map((l) => `${l}: ${run.findingsByLabel[l]}`).join('\n')}>
      {EVIDENCE_LABELS.filter((l) => run.findingsByLabel[l]).map((l) => (
        <span key={l} style={{ flex: run.findingsByLabel[l], background: LABEL_STYLE[l].color }} />
      ))}
    </div>
  );
}

function download(run: ResearchRun) {
  const blob = new Blob([run.report.markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${run.id}-simulated-report.md`;
  a.click();
  URL.revokeObjectURL(url);
}

function RunDetail({ id }: { id: string }) {
  const { t, tx, formatDate } = useI18n();
  const query = useRun(id);
  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-4"><Link to="/history"><ArrowLeft className="rtl:rotate-180" />{t('history.back')}</Link></Button>
      <QueryView query={query}>
        {(run) => (
          <>
            <PageHeader title={run.title} description={`${tx('tasks', run.task)} · ${formatDate(run.createdAt, { dateStyle: 'long', timeStyle: 'short' })}`}
              actions={<><DecisionBadge decision={run.decision} /><Button variant="outline" onClick={() => download(run)}><Download />{t('history.download')}</Button></>} />
            {run.report.missingSections.length > 0 && (
              <div className="mb-4 rounded-lg border border-warn/30 bg-warn/5 p-4 text-sm">
                <p className="flex items-center gap-2 font-semibold text-warn"><TriangleAlert className="h-4 w-4" />{t('history.missing', { n: run.report.missingSections.length })}</p>
                <p className="mt-1 text-muted-foreground" dir="ltr">{run.report.missingSections.join(' · ')}</p>
              </div>
            )}
            {run.errors.length > 0 && (
              <div className="mb-4 rounded-lg border border-bad/30 bg-bad/5 p-4 text-sm" dir="ltr">
                {run.errors.map((e) => <p key={e.stage}><b>{e.stage}</b>: {e.message}</p>)}
              </div>
            )}
            <Card>
              <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
                <CardTitle className="flex items-center gap-2"><FileText className="h-4 w-4" />{t('history.report')}</CardTitle>
                <SimulatedBadge kind={query.data?.kind} />
              </CardHeader>
              <CardContent><Markdown source={run.report.markdown} /></CardContent>
            </Card>
          </>
        )}
      </QueryView>
    </>
  );
}

export default function History() {
  const { id } = useParams();
  const { t, tx, formatDate } = useI18n();
  const query = useRuns();
  if (id) return <RunDetail id={id} />;
  return (
    <>
      <PageHeader title={t('history.title')} description={t('history.subtitle')} />
      <QueryView query={query} isEmpty={(d) => d.length === 0}
        empty={<EmptyState icon={<HistoryIcon className="h-6 w-6" />} title={t('history.emptyTitle')} description={t('history.emptyBody')} />}>
        {(runs) => (
          <Card>
            <ul className="divide-y">
              {runs.map((r) => (
                <li key={r.id}>
                  <Link to={`/history/${r.id}`} className="grid gap-2 px-5 py-4 transition-colors hover:bg-muted/40 md:grid-cols-[1fr_auto_auto_auto] md:items-center md:gap-6">
                    <div className="min-w-0">
                      <p className="truncate font-medium" dir="auto">{r.title}</p>
                      <p className="text-xs text-muted-foreground">{tx('tasks', r.task)} · {formatDate(r.createdAt)} · <span dir="ltr">{r.id}</span></p>
                    </div>
                    <LabelBar run={r} />
                    <Badge variant="muted">{t('history.sections', { n: 12 - r.report.missingSections.length })}</Badge>
                    <DecisionBadge decision={r.decision} />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </QueryView>
    </>
  );
}
