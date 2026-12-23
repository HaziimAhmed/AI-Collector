import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Link } from 'react-router-dom';
import { ShieldAlert, Users } from 'lucide-react';
import { EVIDENCE_LABELS, type AudienceResearch, type Finding } from '@/api/types';
import { useLatestResearch } from '@/hooks/useApi';
import { useI18n } from '@/lib/i18n';
import { useChartAxes } from '@/lib/charts';
import { PageHeader, SectionTitle } from '@/components/common/PageHeader';
import { EmptyState, QueryView } from '@/components/common/States';
import { FindingItem, FindingList, WarningList } from '@/components/common/Findings';
import { ConfidenceBadge, EvidenceLabelBadge, LABEL_STYLE } from '@/components/common/EvidenceLabel';
import { ChartCard } from '@/components/common/ChartCard';
import { ChartTooltip } from '@/components/common/ChartTooltip';
import { ApprovalNote } from '@/components/common/Banners';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

function sectionRows(doc: AudienceResearch, name: (k: string) => string) {
  const sections: [string, Finding[]][] = [
    ['segments', doc.segments], ['painPoints', doc.painPoints], ['motivations', doc.motivations],
    ['interestsBehaviours', doc.interestsBehaviours], ['metaTargetingOptions', doc.metaTargetingOptions], ['exclusions', doc.exclusions],
  ];
  return sections.map(([key, list]) => ({
    section: name(key),
    ...Object.fromEntries(EVIDENCE_LABELS.map((l) => [l, list.filter((f) => f.label === l).length])),
  }));
}

export default function Audience() {
  const { t, tx } = useI18n();
  const query = useLatestResearch();
  const axes = useChartAxes();

  return (
    <>
      <PageHeader title={t('audience.title')} description={t('audience.subtitle')} />
      <QueryView
        query={query}
        isEmpty={(d) => d === null}
        empty={<EmptyState icon={<Users className="h-6 w-6" />} title={t('audience.emptyTitle')} description={t('audience.emptyBody')} action={<Button asChild><Link to="/research">{t('nav.research')}</Link></Button>} />}
      >
        {(doc) => {
          const research = doc!;
          const rows = sectionRows(research, (k) => tx('audience.sections', k));
          return (
            <>
              <div className="grid gap-6 xl:grid-cols-5">
                <div className="xl:col-span-3">
                  <ChartCard
                    title={t('audience.chartTitle')}
                    description={t('audience.chartBody')}
                    chart={
                      <ResponsiveContainer>
                        <BarChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
                          <CartesianGrid {...axes.grid} />
                          <XAxis dataKey="section" {...axes.x} interval={0} tick={{ fontSize: 11 }} />
                          <YAxis {...axes.y} allowDecimals={false} />
                          <Tooltip cursor={{ fill: 'hsl(var(--muted))', opacity: 0.5 }} content={<ChartTooltip />} />
                          <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} />
                          {EVIDENCE_LABELS.map((l, i) => (
                            <Bar key={l} dataKey={l} stackId="a" fill={LABEL_STYLE[l].color} stroke="var(--chart-surface)" strokeWidth={2}
                              radius={i === EVIDENCE_LABELS.length - 1 ? [4, 4, 0, 0] : 0} maxBarSize={44} />
                          ))}
                        </BarChart>
                      </ResponsiveContainer>
                    }
                    table={
                      <Table>
                        <TableHeader><TableRow><TableHead>{t('audience.section')}</TableHead>{EVIDENCE_LABELS.map((l) => <TableHead key={l} className="text-end" dir="ltr">{l}</TableHead>)}</TableRow></TableHeader>
                        <TableBody>{rows.map((r) => (
                          <TableRow key={r.section}><TableCell>{r.section}</TableCell>{EVIDENCE_LABELS.map((l) => <TableCell key={l} className="text-end tabular-nums">{(r as Record<string, unknown>)[l] as number}</TableCell>)}</TableRow>
                        ))}</TableBody>
                      </Table>
                    }
                  />
                </div>
                <Card className="xl:col-span-2">
                  <CardHeader><CardTitle>{t('audience.brief')}</CardTitle></CardHeader>
                  <CardContent>
                    <dl className="space-y-3 text-sm">
                      {(['product', 'objective', 'market'] as const).map((k) => (
                        <div key={k}><dt className="text-xs text-muted-foreground">{t(`research.${k}`)}</dt><dd dir="auto">{research.input[k]}</dd></div>
                      ))}
                      <div><dt className="text-xs text-muted-foreground">{t('research.geography')}</dt><dd className="mt-1 flex flex-wrap gap-1.5">{research.input.geography.map((g) => <Badge key={g} variant="secondary">{g}</Badge>)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">{t('research.overall')}</dt><dd className="mt-1"><ConfidenceBadge value={research.overall.confidence} /></dd></div>
                    </dl>
                    <WarningList items={research.warnings} />
                  </CardContent>
                </Card>
              </div>

              <SectionTitle>{t('audience.details')}</SectionTitle>
              <Tabs defaultValue="segments">
                <TabsList>
                  <TabsTrigger value="segments">{tx('audience.sections', 'segments')}</TabsTrigger>
                  <TabsTrigger value="needs">{t('audience.needs')}</TabsTrigger>
                  <TabsTrigger value="meta">{tx('audience.sections', 'metaTargetingOptions')}</TabsTrigger>
                  <TabsTrigger value="exclusions">{tx('audience.sections', 'exclusions')}</TabsTrigger>
                </TabsList>
                <TabsContent value="segments">
                  <ul className="grid gap-3 lg:grid-cols-3">
                    {research.segments.map((s) => <FindingItem key={s.id} finding={s} sources={research.sources} title={s.name} />)}
                  </ul>
                </TabsContent>
                <TabsContent value="needs" className="space-y-6">
                  {([['painPoints', research.painPoints], ['motivations', research.motivations], ['interestsBehaviours', research.interestsBehaviours]] as const).map(([k, list]) => (
                    <div key={k}><h3 className="mb-2 text-sm font-semibold">{tx('audience.sections', k)}</h3><FindingList findings={list} sources={research.sources} /></div>
                  ))}
                </TabsContent>
                <TabsContent value="meta" className="space-y-4">
                  <div className="flex items-start gap-3 rounded-lg border border-warn/30 bg-warn/5 p-4 text-sm">
                    <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-warn" aria-hidden="true" />
                    <p>{t('audience.metaNote')}</p>
                  </div>
                  <Card>
                    <Table>
                      <TableHeader><TableRow>
                        <TableHead>{t('audience.option')}</TableHead><TableHead>{t('audience.type')}</TableHead><TableHead>{t('common.label')}</TableHead>
                        <TableHead>{t('audience.status')}</TableHead><TableHead>{t('audience.segmentsCol')}</TableHead>
                      </TableRow></TableHeader>
                      <TableBody>
                        {research.metaTargetingOptions.map((o) => (
                          <TableRow key={o.id}>
                            <TableCell className="font-medium" dir="auto">{o.optionName}</TableCell>
                            <TableCell>{tx('optionTypes', o.optionType)}</TableCell>
                            <TableCell><EvidenceLabelBadge label={o.label} /></TableCell>
                            <TableCell>{o.status === 'verified'
                              ? <Badge variant="good">{t('audience.verified')}</Badge>
                              : <Badge variant="warn">{t('audience.toVerify')}</Badge>}</TableCell>
                            <TableCell className="text-xs text-muted-foreground">{o.segmentIds?.length ? o.segmentIds.map((id) => research.segments.find((s) => s.id === id)?.name ?? id).join(', ') : t('audience.allSegments')}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </Card>
                  <ApprovalNote />
                </TabsContent>
                <TabsContent value="exclusions"><FindingList findings={research.exclusions} sources={research.sources} /></TabsContent>
              </Tabs>
            </>
          );
        }}
      </QueryView>
    </>
  );
}
