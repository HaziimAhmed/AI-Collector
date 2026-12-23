import { Link } from 'react-router-dom';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowRight, Bot, ClipboardCheck, FileText, ListChecks, ShieldAlert, Target } from 'lucide-react';
import { EVIDENCE_LABELS } from '@/api/types';
import { useDashboard } from '@/hooks/useApi';
import { useI18n } from '@/lib/i18n';
import { useChartAxes } from '@/lib/charts';
import { PageHeader, SectionTitle } from '@/components/common/PageHeader';
import { QueryView, EmptyState } from '@/components/common/States';
import { StatCard } from '@/components/common/StatCard';
import { ChartCard } from '@/components/common/ChartCard';
import { ChartTooltip } from '@/components/common/ChartTooltip';
import { SafetyBanner } from '@/components/common/Banners';
import { LABEL_STYLE } from '@/components/common/EvidenceLabel';
import { DecisionBadge } from '@/components/common/Decision';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { apiMode } from '@/api';
import { Notice } from '@/components/common/Kit';

export default function Dashboard() {
  const { t, formatNumber, formatCurrency, formatDate } = useI18n();
  const query = useDashboard();
  const axes = useChartAxes();

  return (
    <>
      <PageHeader title={t('dashboard.title')} description={t(apiMode() === 'http' ? 'dashboard.subtitleEngine' : 'dashboard.subtitle')}
        actions={<Button asChild><Link to="/research"><FileText />{t('dashboard.newResearch')}</Link></Button>} />
      <SafetyBanner className="mb-6" />
      <QueryView
        query={query}
        isEmpty={(d) => d.runs === 0 && d.findings === 0 && d.spend === 0 && d.openOwnerDecisions === 0}
        empty={<EmptyState title={t('dashboard.emptyTitle')} description={t('dashboard.emptyBody')} action={<Button asChild><Link to="/research">{t('dashboard.newResearch')}</Link></Button>} />}
      >
        {(d) => {
          const labelRows = EVIDENCE_LABELS.map((label) => ({ label, count: d.findingsByLabel[label] }));
          return (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard label={t('dashboard.runs')} value={formatNumber(d.runs)} icon={<ListChecks />} hint={t('dashboard.runsHint')} />
                <StatCard label={t('dashboard.findings')} value={formatNumber(d.findings)} icon={<ClipboardCheck />} hint={t('dashboard.findingsHint')} />
                <StatCard label={t('dashboard.unverified')} value={formatNumber(d.unverifiedMetaOptions)} icon={<ShieldAlert />} tone="warn" hint={t('dashboard.unverifiedHint')} />
                <StatCard label={t('dashboard.decisions')} value={formatNumber(d.openOwnerDecisions)} icon={<Target />} hint={t('dashboard.decisionsHint')} />
              </div>

              <div className="mt-6 grid gap-6 xl:grid-cols-5">
                <div className="xl:col-span-3">
                  {d.spendTrend.length === 0 ? (
                    <Notice><span data-testid="no-trend">{t('dashboard.noTrend', { total: formatCurrency(d.spend, d.currency || 'EGP'), results: formatNumber(d.results) })}</span></Notice>
                  ) : (
                  <ChartCard
                    title={t('dashboard.spendChart')}
                    description={t('dashboard.spendChartBody', { total: formatCurrency(d.spend, d.currency), results: formatNumber(d.results) })}
                    caveat={t('charts.simulatedCaveat')}
                    chart={
                      <ResponsiveContainer>
                        <AreaChart data={d.spendTrend} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                          <defs>
                            <linearGradient id="spendFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="var(--series-1)" stopOpacity={0.3} />
                              <stop offset="100%" stopColor="var(--series-1)" stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid {...axes.grid} />
                          <XAxis dataKey="date" {...axes.x} tickFormatter={(v: string) => formatDate(v, { day: 'numeric', month: 'short' })} />
                          <YAxis {...axes.y} tickFormatter={(v: number) => formatNumber(v, { notation: 'compact' })} />
                          <Tooltip cursor={{ stroke: 'var(--chart-axis)', strokeDasharray: '3 3' }} content={<ChartTooltip format={(v) => formatCurrency(v, d.currency)} labelFormat={(l) => formatDate(l)} />} />
                          <Area type="monotone" dataKey="spend" name={t('performance.spend')} stroke="var(--series-1)" strokeWidth={2} fill="url(#spendFill)" activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--chart-surface)' }} />
                        </AreaChart>
                      </ResponsiveContainer>
                    }
                    table={
                      <Table><TableHeader><TableRow><TableHead>{t('common.date')}</TableHead><TableHead className="text-end">{t('performance.spend')}</TableHead></TableRow></TableHeader>
                        <TableBody>{d.spendTrend.map((p) => <TableRow key={p.date}><TableCell>{formatDate(p.date)}</TableCell><TableCell className="text-end tabular-nums">{formatCurrency(p.spend, d.currency)}</TableCell></TableRow>)}</TableBody></Table>
                    }
                  />
                  )}
                </div>
                <div className="xl:col-span-2">
                  <ChartCard
                    title={t('dashboard.labelChart')}
                    description={t('dashboard.labelChartBody')}
                    chart={
                      <ResponsiveContainer>
                        <BarChart data={labelRows} layout="vertical" margin={{ top: 4, right: 32, left: 8, bottom: 4 }} barCategoryGap={10}>
                          <XAxis type="number" hide />
                          <YAxis type="category" dataKey="label" width={170} tickLine={false} axisLine={false} />
                          <Tooltip cursor={{ fill: 'hsl(var(--muted))', opacity: 0.5 }} content={<ChartTooltip format={(v) => formatNumber(v)} />} />
                          <Bar dataKey="count" name={t('dashboard.findings')} radius={[0, 4, 4, 0]} maxBarSize={26}>
                            {labelRows.map((r) => <Cell key={r.label} fill={LABEL_STYLE[r.label].color} />)}
                            <LabelList dataKey="count" position="right" className="fill-foreground text-xs" />
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    }
                    table={
                      <Table><TableHeader><TableRow><TableHead>{t('common.label')}</TableHead><TableHead className="text-end">{t('common.count')}</TableHead></TableRow></TableHeader>
                        <TableBody>{labelRows.map((r) => <TableRow key={r.label}><TableCell dir="ltr">{r.label}</TableCell><TableCell className="text-end">{r.count}</TableCell></TableRow>)}</TableBody></Table>
                    }
                  />
                </div>
              </div>

              <SectionTitle extra={<Button asChild variant="link" size="sm"><Link to="/history">{t('common.viewAll')} <ArrowRight className="rtl:rotate-180" /></Link></Button>}>{t('dashboard.recent')}</SectionTitle>
              <div className="grid gap-6 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                  <ul className="divide-y">
                    {d.recentRuns.map((r) => (
                      <li key={r.id}>
                        <Link to={`/history/${r.id}`} className="flex flex-wrap items-center gap-3 px-5 py-3.5 transition-colors hover:bg-muted/40">
                          <FileText className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                          <span className="min-w-0 flex-1 truncate text-sm font-medium" dir="auto">{r.title}</span>
                          <span className="text-xs text-muted-foreground">{formatDate(r.createdAt)}</span>
                          <DecisionBadge decision={r.decision} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Card>
                <Card>
                  <CardHeader><CardTitle className="flex items-center gap-2"><Bot className="h-4 w-4 text-primary" />{t('dashboard.team')}</CardTitle></CardHeader>
                  <CardContent className="space-y-3 text-sm">
                    <p className="text-muted-foreground">{t('dashboard.teamBody')}</p>
                    <dl className="grid grid-cols-2 gap-3">
                      <div className="rounded-lg bg-muted/50 p-3"><dt className="text-xs text-muted-foreground">{t('dashboard.agents')}</dt><dd className="text-xl font-semibold">12</dd></div>
                      <div className="rounded-lg bg-muted/50 p-3"><dt className="text-xs text-muted-foreground">{t('dashboard.liveAgents')}</dt><dd className="text-xl font-semibold">0</dd></div>
                    </dl>
                    <Button asChild variant="outline" className="w-full"><Link to="/agents">{t('dashboard.openAgents')}</Link></Button>
                  </CardContent>
                </Card>
              </div>
            </>
          );
        }}
      </QueryView>
    </>
  );
}
