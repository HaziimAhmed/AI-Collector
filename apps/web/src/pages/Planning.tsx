import { useState } from 'react';
import { Ban, CircleAlert, ClipboardList, Octagon, Shuffle } from 'lucide-react';
import type { PlanOptions } from '@/api/types';
import { useAudiencePlan } from '@/hooks/useApi';
import { useI18n } from '@/lib/i18n';
import { PageHeader, SectionTitle } from '@/components/common/PageHeader';
import { EmptyState, QueryView } from '@/components/common/States';
import { WarningList } from '@/components/common/Findings';
import { EvidenceLabelBadge } from '@/components/common/EvidenceLabel';
import { ApprovalNote } from '@/components/common/Banners';
import { SimulatedBadge } from '@/components/common/Simulated';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';

export default function Planning() {
  const { t, tx } = useI18n();
  const [draft, setDraft] = useState({ targetCost: '60', maxAdSets: '4' });
  const [options, setOptions] = useState<PlanOptions>({ targetCost: 60, maxAdSets: 4 });
  const query = useAudiencePlan(options);

  const apply = () => {
    const cost = Number(draft.targetCost);
    const max = Number(draft.maxAdSets);
    setOptions({ ...(draft.targetCost.trim() ? { targetCost: cost } : {}), maxAdSets: max });
  };

  return (
    <>
      <PageHeader title={t('planning.title')} description={t('planning.subtitle')} />
      <ApprovalNote className="mb-6" />
      <Card className="mb-6">
        <CardHeader><CardTitle>{t('planning.settings')}</CardTitle><CardDescription>{t('planning.settingsBody')}</CardDescription></CardHeader>
        <CardContent>
          <form className="flex flex-wrap items-end gap-4" onSubmit={(e) => { e.preventDefault(); apply(); }}>
            <div className="space-y-1.5">
              <Label htmlFor="target">{t('planning.targetCost')}</Label>
              <Input id="target" inputMode="decimal" className="w-40" value={draft.targetCost} onChange={(e) => setDraft((d) => ({ ...d, targetCost: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="max">{t('planning.maxAdSets')}</Label>
              <Input id="max" type="number" min={1} max={6} className="w-28" value={draft.maxAdSets} onChange={(e) => setDraft((d) => ({ ...d, maxAdSets: e.target.value }))} />
            </div>
            <Button type="submit"><Shuffle />{t('planning.propose')}</Button>
          </form>
        </CardContent>
      </Card>

      <QueryView
        query={query}
        isEmpty={(p) => p.adSets.length === 0}
        empty={<EmptyState icon={<ClipboardList className="h-6 w-6" />} title={t('planning.emptyTitle')} description={t('planning.emptyBody')} />}
      >
        {(plan) => (
          <>
            <WarningList items={plan.warnings} />
            <SectionTitle extra={<SimulatedBadge kind={query.data?.kind} />}>{t('planning.proposals', { n: plan.adSets.length })}</SectionTitle>
            <div className="grid gap-4 lg:grid-cols-2">
              {plan.adSets.map((a) => (
                <Card key={a.id} className="flex flex-col">
                  <CardHeader>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" dir="ltr">{a.id}</Badge>
                      <CardTitle>{a.name}</CardTitle>
                      <Badge variant="secondary">{t('planning.proposal')}</Badge>
                      {a.readyToBuild ? <Badge variant="good">{t('planning.ready')}</Badge> : <Badge variant="warn"><Ban />{t('planning.notReady')}</Badge>}
                    </div>
                    <CardDescription dir="auto">{a.hypothesis}</CardDescription>
                  </CardHeader>
                  <CardContent className="flex-1 space-y-4 text-sm">
                    <div>
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('planning.options')}</p>
                      <ul className="space-y-1.5">
                        {a.options.map((o) => (
                          <li key={o.optionId} className="flex flex-wrap items-center gap-2">
                            <span className="font-medium" dir="auto">{o.name}</span>
                            <span className="text-xs text-muted-foreground">{tx('optionTypes', o.type)}</span>
                            <EvidenceLabelBadge label={o.label} />
                            {o.status === 'verified' ? <Badge variant="good">{t('audience.verified')}</Badge> : <Badge variant="warn">{t('audience.toVerify')}</Badge>}
                          </li>
                        ))}
                      </ul>
                    </div>
                    {a.blockers.length > 0 && (
                      <div className="rounded-md border border-warn/30 bg-warn/5 p-3">
                        <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-warn"><CircleAlert className="h-3.5 w-3.5" />{t('planning.blockers', { n: a.blockers.length })}</p>
                        <ul className="list-disc space-y-0.5 ps-5 text-xs text-muted-foreground" dir="auto">{a.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
                      </div>
                    )}
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="rounded-md bg-muted/50 p-3"><p className="text-xs text-muted-foreground">{t('planning.oneThing')}</p><p className="mt-0.5" dir="auto">{a.changesOneThing}</p></div>
                      <div className="rounded-md bg-muted/50 p-3"><p className="flex items-center gap-1 text-xs text-muted-foreground"><Octagon className="h-3 w-3" />{t('planning.stopRule')}</p><p className="mt-0.5" dir="auto">{a.stopRule}</p></div>
                    </div>
                    <p className="border-t pt-3 text-xs text-muted-foreground">{t('planning.approvalState')}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
            <Card className="mt-6">
              <CardHeader><CardTitle>{t('planning.exclusions')}</CardTitle></CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm">{plan.exclusions.map((e) => <li key={e.id} className="flex flex-wrap items-center gap-2"><EvidenceLabelBadge label={e.label} /><span dir="auto">{e.statement}</span></li>)}</ul>
                <p className="mt-4 text-xs text-muted-foreground">{t('planning.never')}: <span dir="ltr">{plan.approval.neverDoneByThisSystem.join(', ')}</span></p>
              </CardContent>
            </Card>
          </>
        )}
      </QueryView>
    </>
  );
}
