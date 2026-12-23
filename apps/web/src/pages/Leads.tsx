import { Bar, BarChart, CartesianGrid, ErrorBar, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ShieldCheck, Users } from 'lucide-react';
import type { LeadVerdict } from '@/api/types';
import { useLeadQuality } from '@/hooks/useApi';
import { useI18n } from '@/lib/i18n';
import { useChartAxes } from '@/lib/charts';
import { PageHeader, SectionTitle } from '@/components/common/PageHeader';
import { EmptyState, QueryView } from '@/components/common/States';
import { WarningList } from '@/components/common/Findings';
import { StatCard } from '@/components/common/StatCard';
import { ChartCard } from '@/components/common/ChartCard';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const VERDICT_VARIANT: Record<LeadVerdict, 'good' | 'bad' | 'muted' | 'outline'> = {
  'above-average': 'good', 'below-average': 'bad', unclear: 'outline', 'not-enough-data': 'muted',
};

export default function Leads() {
  const { t, tx, formatNumber, formatPercent } = useI18n();
  const query = useLeadQuality();
  const axes = useChartAxes();

  return (
    <>
      <PageHeader title={t('leads.title')} description={t('leads.subtitle')} />
      <QueryView
        query={query}
        isEmpty={(d) => d.overall.total === 0}
        empty={<EmptyState icon={<Users className="h-6 w-6" />} title={t('leads.emptyTitle')} description={t('leads.emptyBody')} />}
      >
        {(q) => {
          const o = q.overall;
          const rows = q.adSets.map((s) => ({
            adSet: s.adSet,
            rate: s.qualifiedRate ?? 0,
            err: s.interval && s.qualifiedRate !== null ? [s.qualifiedRate - s.interval[0], s.interval[1] - s.qualifiedRate] : [0, 0],
          }));
          return (
            <>
              <div className="mb-6 flex items-start gap-3 rounded-lg border bg-muted/40 p-4 text-sm">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                <p className="text-muted-foreground">{t('leads.privacy')}</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard label={t('leads.total')} value={formatNumber(o.total)} hint={t('leads.pendingHint', { pending: o.pending, noAnswer: o.noAnswer })} />
                <StatCard label={t('leads.decided')} value={formatNumber(o.decided)} hint={t('leads.minSample', { n: q.minSample })} />
                <StatCard label={t('leads.qualified')} value={formatNumber(o.qualified)} />
                <StatCard label={t('leads.rate')} value={o.qualifiedRate === null ? '-' : formatPercent(o.qualifiedRate)}
                  hint={o.interval ? t('leads.range', { low: formatPercent(o.interval[0]), high: formatPercent(o.interval[1]) }) : undefined} />
              </div>

              <div className="mt-6">
                <ChartCard
                  title={t('leads.chartTitle')}
                  description={t('leads.chartBody')}
                  caveat={t('leads.chartCaveat')}
                  chart={
                    <ResponsiveContainer>
                      <BarChart data={rows} margin={{ top: 20, right: 12, left: 0, bottom: 0 }} barCategoryGap="35%">
                        <CartesianGrid {...axes.grid} />
                        <XAxis dataKey="adSet" {...axes.x} interval={0} tick={{ fontSize: 11 }} />
                        <YAxis {...axes.y} domain={[0, 1]} tickFormatter={(v: number) => formatPercent(v)} />
                        <Tooltip cursor={{ fill: 'hsl(var(--muted))', opacity: 0.5 }} content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const s = q.adSets.find((x) => x.adSet === payload[0].payload.adSet)!;
                          return (
                            <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
                              <p className="font-medium">{s.adSet}</p>
                              <p>{t('leads.rate')}: <b>{s.qualifiedRate === null ? '-' : formatPercent(s.qualifiedRate)}</b></p>
                              {s.interval && <p className="text-muted-foreground">{t('leads.range', { low: formatPercent(s.interval[0]), high: formatPercent(s.interval[1]) })}</p>}
                              <p className="text-muted-foreground">{t('leads.ofDecided', { q: s.qualified, d: s.decided })}</p>
                            </div>
                          );
                        }} />
                        {o.qualifiedRate !== null && (
                          <ReferenceLine y={o.qualifiedRate} stroke="var(--chart-axis)" strokeDasharray="4 4" ifOverflow="extendDomain" />
                        )}
                        <Bar dataKey="rate" name={t('leads.rate')} fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={56}>
                          <ErrorBar dataKey="err" width={10} strokeWidth={2} stroke="hsl(var(--foreground))" direction="y" />
                          <LabelList dataKey="rate" position="insideBottom" offset={8} formatter={(v: number) => formatPercent(v)} className="fill-white text-xs font-semibold" />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  }
                  table={
                    <Table><TableHeader><TableRow><TableHead>{t('leads.adSet')}</TableHead><TableHead className="text-end">{t('leads.rate')}</TableHead><TableHead className="text-end">{t('leads.interval')}</TableHead></TableRow></TableHeader>
                      <TableBody>{q.adSets.map((s) => (
                        <TableRow key={s.adSet}><TableCell>{s.adSet}</TableCell><TableCell className="text-end">{s.qualifiedRate === null ? '-' : formatPercent(s.qualifiedRate)}</TableCell>
                          <TableCell className="text-end">{s.interval ? `${formatPercent(s.interval[0])} – ${formatPercent(s.interval[1])}` : '-'}</TableCell></TableRow>
                      ))}</TableBody></Table>
                  }
                />
              </div>

              <SectionTitle>{t('leads.byAdSet')}</SectionTitle>
              <Card>
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>{t('leads.adSet')}</TableHead><TableHead className="text-end">{t('leads.total')}</TableHead><TableHead className="text-end">{t('leads.decided')}</TableHead>
                    <TableHead className="text-end">{t('leads.qualified')}</TableHead><TableHead className="text-end">{t('leads.rate')}</TableHead>
                    <TableHead className="text-end">{t('leads.costPerQualified')}</TableHead><TableHead>{t('leads.verdict')}</TableHead><TableHead>{t('leads.budgetFit')}</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {q.adSets.map((s) => (
                      <TableRow key={s.adSet}>
                        <TableCell className="font-medium">{s.adSet}</TableCell>
                        <TableCell className="text-end tabular-nums">{s.total}</TableCell>
                        <TableCell className="text-end tabular-nums">{s.decided}</TableCell>
                        <TableCell className="text-end tabular-nums">{s.qualified}</TableCell>
                        <TableCell className="text-end tabular-nums">{s.qualifiedRate === null ? '-' : formatPercent(s.qualifiedRate)}</TableCell>
                        <TableCell className="text-end tabular-nums">{s.costPerQualified === null ? '-' : formatNumber(s.costPerQualified, { maximumFractionDigits: 0 })}</TableCell>
                        <TableCell><Badge variant={VERDICT_VARIANT[s.verdict]}>{tx('leads.verdicts', s.verdict)}</Badge></TableCell>
                        <TableCell>
                          <div className="flex h-2 w-28 overflow-hidden rounded-full bg-muted" title={`yes ${s.budgetFit.yes} · partly ${s.budgetFit.partly} · no ${s.budgetFit.no} · unknown ${s.budgetFit.unknown}`}>
                            {(['yes', 'partly', 'no', 'unknown'] as const).map((k, i) => (
                              <span key={k} style={{ width: `${(s.budgetFit[k] / Math.max(1, s.total)) * 100}%`, background: `var(--series-${[3, 4, 2, 1][i]})` }} />
                            ))}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <p className="border-t p-3 text-xs text-muted-foreground">{t('leads.budgetLegend')}</p>
              </Card>
              <WarningList items={q.warnings} />
            </>
          );
        }}
      </QueryView>
    </>
  );
}
