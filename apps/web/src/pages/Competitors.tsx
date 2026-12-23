import { Building2, Check, Minus } from 'lucide-react';
import { useCompetitors } from '@/hooks/useApi';
import { useI18n } from '@/lib/i18n';
import { PageHeader, SectionTitle } from '@/components/common/PageHeader';
import { EmptyState, QueryView } from '@/components/common/States';
import { WarningList } from '@/components/common/Findings';
import { ConfidenceBadge, EvidenceLabelBadge } from '@/components/common/EvidenceLabel';
import { StatCard } from '@/components/common/StatCard';
import { SimulatedBadge } from '@/components/common/Simulated';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export default function Competitors() {
  const { t, tx } = useI18n();
  const query = useCompetitors();

  return (
    <>
      <PageHeader title={t('competitors.title')} description={t('competitors.subtitle')} />
      <QueryView
        query={query}
        isEmpty={(d) => d.competitors.length === 0}
        empty={<EmptyState icon={<Building2 className="h-6 w-6" />} title={t('competitors.emptyTitle')} description={t('competitors.emptyBody')} />}
      >
        {(c) => {
          const themes = [...new Set([...c.themes.map((x) => x.theme), ...c.unclaimedOwnThemes])];
          const has = (name: string, theme: string) => c.themes.some((x) => x.theme === theme && x.competitors.includes(name));
          return (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard label={t('competitors.count')} value={c.competitors.length} icon={<Building2 />} />
                <StatCard label={t('competitors.coverage')} value={<span className="text-lg">{tx('competitors.coverageValues', c.coverage)}</span>} />
                <StatCard label={t('competitors.shared')} value={c.sharedThemes.length} hint={c.sharedThemes.map((s) => s.theme).join(', ')} />
                <StatCard label={t('competitors.unclaimed')} value={c.unclaimedOwnThemes.length} hint={c.unclaimedOwnThemes.join(', ')} tone="good" />
              </div>

              <SectionTitle extra={<SimulatedBadge kind={query.data?.kind} />}>{t('competitors.matrix')}</SectionTitle>
              <Card>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('competitors.theme')}</TableHead>
                      {c.competitors.map((comp) => <TableHead key={comp.name} className="text-center">{comp.name}</TableHead>)}
                      <TableHead className="text-center">{t('competitors.you')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {themes.map((theme) => {
                      const own = c.unclaimedOwnThemes.includes(theme);
                      return (
                        <TableRow key={theme}>
                          <TableCell className="font-medium" dir="auto">{theme}</TableCell>
                          {c.competitors.map((comp) => (
                            <TableCell key={comp.name} className="text-center">
                              {has(comp.name, theme)
                                ? <Check className="mx-auto h-4 w-4 text-primary" aria-label={t('competitors.seen')} />
                                : <Minus className="mx-auto h-4 w-4 text-muted-foreground/50" aria-label={t('competitors.notSeen')} />}
                            </TableCell>
                          ))}
                          <TableCell className="text-center">{own ? <Badge variant="good">{t('competitors.unclaimedBadge')}</Badge> : <span className="text-xs text-muted-foreground">-</span>}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
                <p className="border-t p-3 text-xs text-muted-foreground">{t('competitors.matrixNote')}</p>
              </Card>

              <SectionTitle>{t('competitors.observations')}</SectionTitle>
              <div className="grid gap-4 lg:grid-cols-3">
                {c.competitors.map((comp) => (
                  <Card key={comp.name}>
                    <CardHeader><CardTitle className="flex items-center gap-2"><Building2 className="h-4 w-4 text-muted-foreground" />{comp.name}</CardTitle></CardHeader>
                    <CardContent>
                      {comp.observations.length ? (
                        <ul className="space-y-3">
                          {comp.observations.map((o) => (
                            <li key={o.id} className="rounded-md border p-3 text-sm">
                              <div className="mb-1.5 flex flex-wrap items-center gap-2"><EvidenceLabelBadge label={o.label} /><ConfidenceBadge value={o.confidence} /><Badge variant="muted">{o.theme}</Badge></div>
                              <p dir="auto">{o.statement}</p>
                              {o.downgraded && <p className="mt-1 text-xs text-warn">{t('findings.downgraded')}: {o.downgraded}</p>}
                              <p className="mt-1 text-[11px] text-muted-foreground" dir="ltr">{o.sourceIds.join(', ') || t('findings.noSource')}</p>
                            </li>
                          ))}
                        </ul>
                      ) : <p className="text-sm text-muted-foreground">{t('competitors.noObservations')}</p>}
                    </CardContent>
                  </Card>
                ))}
              </div>

              <div className="mt-6 grid gap-4 lg:grid-cols-2">
                <WarningList items={c.warnings} />
                {c.rejected.length > 0 && (
                  <div className="rounded-lg border border-bad/30 bg-bad/5 p-4 text-sm">
                    <p className="mb-2 font-semibold text-bad">{t('competitors.rejected')}</p>
                    <ul className="list-disc space-y-1 ps-5 text-muted-foreground" dir="ltr">{c.rejected.map((r) => <li key={r.id}>{r.competitor} · {r.id}: {r.reason}</li>)}</ul>
                  </div>
                )}
              </div>
            </>
          );
        }}
      </QueryView>
    </>
  );
}
