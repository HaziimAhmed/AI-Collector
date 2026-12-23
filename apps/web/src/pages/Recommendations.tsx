import { useState } from 'react';
import { Lightbulb } from 'lucide-react';
import { RECOMMENDATION_TYPES, type Recommendation, type RecommendationType } from '@/api/types';
import { useRecommendations } from '@/hooks/useApi';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, QueryView } from '@/components/common/States';
import { ConfidenceBadge, EvidenceLabelBadge } from '@/components/common/EvidenceLabel';
import { ApprovalNote } from '@/components/common/Banners';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { apiMode } from '@/api';
import { RecordDecision } from '@/components/bridge/EngineStore';

const TONE: Partial<Record<RecommendationType, 'bad' | 'warn' | 'good' | 'muted' | 'secondary'>> = {
  stop: 'bad', fix: 'warn', 'verify-option': 'warn', keep: 'good', wait: 'muted', 'test-next': 'secondary', 'collect-data': 'secondary',
};

function basisText(b: Recommendation['basis'][number]) {
  const v = b.value;
  return `${b.fact}: ${typeof v === 'number' ? Math.round(v * 100) / 100 : v === null ? 'n/a' : String(v)}`;
}

export default function Recommendations() {
  const { t, tx } = useI18n();
  const query = useRecommendations();
  const [filter, setFilter] = useState<RecommendationType | 'all'>('all');

  return (
    <>
      <PageHeader title={t('recs.title')} description={t('recs.subtitle')} />
      <ApprovalNote className="mb-6" />
      <QueryView
        query={query}
        isEmpty={(d) => d.recommendations.length === 0}
        empty={<EmptyState icon={<Lightbulb className="h-6 w-6" />} title={t('recs.emptyTitle')} description={t('recs.emptyBody')} />}
      >
        {(d) => {
          const present = RECOMMENDATION_TYPES.filter((ty) => d.recommendations.some((r) => r.type === ty));
          const list = d.recommendations.filter((r) => filter === 'all' || r.type === filter);
          return (
            <>
              <div role="group" aria-label={t('recs.filter')} className="mb-4 flex flex-wrap gap-2">
                {(['all', ...present] as const).map((f) => (
                  <button key={f} type="button" onClick={() => setFilter(f)} aria-pressed={filter === f}
                    className={cn('rounded-full border px-3 py-1 text-sm transition-colors', filter === f ? 'border-primary bg-primary text-primary-foreground' : 'bg-card text-muted-foreground hover:text-foreground')}>
                    {f === 'all' ? t('common.all') : tx('recs.types', f)}
                    <span className="ms-1.5 opacity-70">{f === 'all' ? d.recommendations.length : d.recommendations.filter((r) => r.type === f).length}</span>
                  </button>
                ))}
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                {list.map((r) => (
                  <Card key={r.id}>
                    <CardHeader>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={TONE[r.type] ?? 'muted'} className="uppercase">{tx('recs.types', r.type)}</Badge>
                        <CardTitle className="text-sm">{r.subject}</CardTitle>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <EvidenceLabelBadge label={r.label} />
                        <ConfidenceBadge value={r.confidence} />
                        <Badge variant="outline">{t('recs.advice')}</Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3 text-sm">
                      <p dir="auto"><span className="font-medium">{t('recs.reason')}: </span>{tx('recs.reasons', r.reason)}</p>
                      <dl className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
                        <div><dt className="font-medium text-foreground/80">{t('findings.why')}</dt><dd dir="auto">{r.why}</dd></div>
                        <div><dt className="font-medium text-foreground/80">{t('findings.wrongIf')}</dt><dd dir="auto">{r.wrongIf}</dd></div>
                      </dl>
                      {r.basis.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">{r.basis.map((b, i) => <span key={i} className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground" dir="ltr">{basisText(b)}</span>)}</div>
                      )}
                      {r.warnings && r.warnings.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">{r.warnings.map((w) => <Badge key={w} variant="warn">{tx('recs.warnings', w)}</Badge>)}</div>
                      )}
                      <p className="border-t pt-3 text-xs text-muted-foreground">{t('recs.approvalState')}</p>
                      {apiMode() === 'http' && <RecordDecision action={`recommendation.${r.type.toLowerCase().replace(/[^a-z0-9.-]/g, '-')}`} text={`${r.type} ${r.subject}: ${r.why}`} />}
                    </CardContent>
                  </Card>
                ))}
              </div>
              <p className="mt-6 text-xs text-muted-foreground" dir="ltr">{d.approval.note}</p>
            </>
          );
        }}
      </QueryView>
    </>
  );
}
