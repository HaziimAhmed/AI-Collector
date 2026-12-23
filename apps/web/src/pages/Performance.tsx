import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { LineChart as LineIcon, MousePointerClick, Target, Wallet } from 'lucide-react';
import { useAdsPerformance } from '@/hooks/useApi';
import { useI18n } from '@/lib/i18n';
import { useChartAxes } from '@/lib/charts';
import { TARGET_COST } from '@/api/mock/demo-inputs';
import { PageHeader, SectionTitle } from '@/components/common/PageHeader';
import { EmptyState, QueryView } from '@/components/common/States';
import { StatCard } from '@/components/common/StatCard';
import { ChartCard } from '@/components/common/ChartCard';
import { ChartTooltip } from '@/components/common/ChartTooltip';
import { ApprovalNote } from '@/components/common/Banners';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { apiMode } from '@/api';
import { Notice } from '@/components/common/Kit';

const RANGES = [7, 14, 30] as const;

export default function Performance() {
  const { t, tx, locale, formatNumber, formatCurrency, formatDate, formatPercent } = useI18n();
  const [range, setRange] = useState<number>(30);
  const query = useAdsPerformance(range);
  const axes = useChartAxes();

  const rangePicker = (
    <div role="group" aria-label={t('performance.range')} className="inline-flex rounded-md border bg-card p-0.5">
      {RANGES.map((r) => (
        <button key={r} type="button" onClick={() => setRange(r)} aria-pressed={range === r}
          className={cn('rounded px-3 py-1 text-sm transition-colors', range === r ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>
          {t('performance.days', { n: r })}
        </button>
      ))}
    </div>
  );

  return (
    <>
      {/* Engine mode shows the owner's saved Ads Manager summary: it has no date range and no daily figures. */}
      <PageHeader title={t('performance.title')} description={t(apiMode() === 'http' ? 'performance.subtitleEngine' : 'performance.subtitle')} actions={apiMode() === 'http' ? undefined : rangePicker} />
      <QueryView
        query={query}
        isEmpty={(d) => d.daily.length === 0 && d.rows.length === 0}
        empty={<EmptyState icon={<LineIcon className="h-6 w-6" />} title={t('performance.emptyTitle')} description={t('performance.emptyBody')} />}
      >
        {(p) => {
          // Totals from the daily figures when there are any; otherwise from the ad set rows (an Ads Manager summary export).
          const daily = p.daily.length > 0;
          const sum = (f: (x: { spend?: number | null; results?: number | null; impressions?: number | null; clicks?: number | null }) => number | null | undefined) =>
            (daily ? p.daily : p.rows).reduce((a, x) => a + (f(x) ?? 0), 0);
          const spend = sum((x) => x.spend);
          const results = sum((x) => x.results);
          const impressions = sum((x) => x.impressions);
          const clicks = sum((x) => x.clicks);
          const dateTick = (v: string) => formatDate(v, { day: 'numeric', month: 'short' });
          const smallChart = (key: 'spend' | 'results', kind: 'bar' | 'line') => (
            <ResponsiveContainer>
              {kind === 'bar' ? (
                <BarChart data={p.daily} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid {...axes.grid} />
                  <XAxis dataKey="date" {...axes.x} tickFormatter={dateTick} />
                  <YAxis {...axes.y} tickFormatter={(v: number) => formatNumber(v, { notation: 'compact' })} />
                  <Tooltip cursor={{ fill: 'hsl(var(--muted))', opacity: 0.5 }} content={<ChartTooltip format={(v) => formatCurrency(v, p.currency)} labelFormat={(l) => formatDate(l)} />} />
                  <Bar dataKey={key} name={t(`performance.${key}`)} fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={22} />
                </BarChart>
              ) : (
                <LineChart data={p.daily} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid {...axes.grid} />
                  <XAxis dataKey="date" {...axes.x} tickFormatter={dateTick} />
                  <YAxis {...axes.y} allowDecimals={false} />
                  <Tooltip cursor={{ stroke: 'var(--chart-axis)', strokeDasharray: '3 3' }} content={<ChartTooltip format={(v) => formatNumber(v)} labelFormat={(l) => formatDate(l)} />} />
                  <Line type="monotone" dataKey={key} name={t(`performance.${key}`)} stroke="var(--series-2)" strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--chart-surface)' }} />
                </LineChart>
              )}
            </ResponsiveContainer>
          );
          const dailyTable = (
            <Table><TableHeader><TableRow><TableHead>{t('common.date')}</TableHead><TableHead className="text-end">{t('performance.spend')}</TableHead><TableHead className="text-end">{t('performance.results')}</TableHead></TableRow></TableHeader>
              <TableBody>{p.daily.map((d) => <TableRow key={d.date}><TableCell>{formatDate(d.date)}</TableCell><TableCell className="text-end tabular-nums">{formatCurrency(d.spend, p.currency)}</TableCell><TableCell className="text-end tabular-nums">{d.results}</TableCell></TableRow>)}</TableBody></Table>
          );
          return (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard label={t('performance.spend')} value={formatCurrency(spend, p.currency)} icon={<Wallet />} />
                <StatCard label={t('performance.results')} value={formatNumber(results)} icon={<Target />} />
                <StatCard label={t('performance.cpr')} value={results ? formatCurrency(spend / results, p.currency) : '-'} hint={apiMode() === 'http' ? undefined : t('performance.target', { v: formatCurrency(TARGET_COST, p.currency) })} />
                <StatCard label={t('performance.ctr')} value={impressions ? formatPercent(clicks / impressions, 2) : '-'} icon={<MousePointerClick />} />
              </div>
              {daily ? (
                <div className="mt-6 grid gap-6 lg:grid-cols-2">
                  <ChartCard title={t('performance.spendChart')} chart={smallChart('spend', 'bar')} table={dailyTable} caveat={t('charts.simulatedCaveat')} />
                  <ChartCard title={t('performance.resultsChart')} chart={smallChart('results', 'line')} table={dailyTable} caveat={t('performance.twoCharts')} />
                </div>
              ) : (
                <Notice className="mt-6"><span data-testid="no-daily">{locale === 'ar' ? 'ملف ملخص مدير الإعلانات لا يحتوي أرقامًا يومية، لذلك لا توجد رسوم يومية. الأرقام أدناه من ملفك المحفوظ.' : 'An Ads Manager summary export has no daily figures, so there are no daily charts. The figures below come from your saved export.'}</span></Notice>
              )}

              <SectionTitle extra={<Button asChild variant="link" size="sm"><Link to="/recommendations">{t('nav.recommendations')}</Link></Button>}>{t('performance.byAdSet')}</SectionTitle>
              <Card>
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>{t('leads.adSet')}</TableHead><TableHead className="text-end">{t('performance.spend')}</TableHead><TableHead className="text-end">{t('performance.results')}</TableHead>
                    <TableHead className="text-end">{t('performance.cpr')}</TableHead><TableHead className="text-end">{t('performance.ctr')}</TableHead><TableHead className="text-end">{t('performance.frequency')}</TableHead>
                    <TableHead>{t('performance.advice')}</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {p.rows.map((r) => {
                      const s = r.advice;
                      const warn = s?.warnings ?? [];
                      return (
                        <TableRow key={r.adset}>
                          <TableCell className="font-medium">{r.adset}</TableCell>
                          <TableCell className="text-end tabular-nums">{formatCurrency(r.spend ?? 0, p.currency)}</TableCell>
                          <TableCell className="text-end tabular-nums">{r.results ?? '-'}</TableCell>
                          <TableCell className="text-end tabular-nums">{r.results ? formatCurrency((r.spend ?? 0) / r.results, p.currency) : '-'}</TableCell>
                          <TableCell className="text-end tabular-nums">{r.impressions ? formatPercent((r.clicks ?? 0) / r.impressions, 2) : '-'}</TableCell>
                          <TableCell className="text-end tabular-nums">{r.reach ? formatNumber((r.impressions ?? 0) / r.reach, { maximumFractionDigits: 1 }) : '-'}</TableCell>
                          <TableCell>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {s ? <Badge variant={s.action === 'stop' ? 'bad' : s.action === 'fix' ? 'warn' : s.action === 'keep' ? 'good' : 'muted'}>{tx('recs.types', s.action)}</Badge> : <span className="text-xs text-muted-foreground">—</span>}
                              {warn.map((w) => <Badge key={w} variant="outline">{tx('recs.warnings', w)}</Badge>)}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
                <p className="border-t p-3 text-xs text-muted-foreground">{t('performance.adviceNote')}</p>
              </Card>
              <ApprovalNote className="mt-6" />
            </>
          );
        }}
      </QueryView>
    </>
  );
}
