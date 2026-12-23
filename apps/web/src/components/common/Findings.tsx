import { CornerDownRight, Link2, TriangleAlert } from 'lucide-react';
import type { Finding, Source } from '@/api/types';
import { useI18n } from '@/lib/i18n';
import { ConfidenceBadge, EvidenceLabelBadge } from './EvidenceLabel';

/** One claim with its label, confidence, reasoning and sources. Statements stay in their original language. */
export function FindingItem({ finding, sources = [], title }: { finding: Finding; sources?: Source[]; title?: string }) {
  const { t } = useI18n();
  const used = sources.filter((s) => finding.sourceIds.includes(s.id));
  return (
    <li className="rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <EvidenceLabelBadge label={finding.label} />
        <ConfidenceBadge value={finding.confidence} />
        {finding.downgraded && (
          <span className="inline-flex items-center gap-1 text-[11px] text-warn"><TriangleAlert className="h-3 w-3" aria-hidden="true" />{t('findings.downgraded')}</span>
        )}
      </div>
      {title && <p className="mt-2 text-sm font-semibold">{title}</p>}
      <p className="mt-2 text-sm leading-relaxed" dir="auto">{finding.statement}</p>
      <dl className="mt-3 grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
        <div><dt className="font-medium text-foreground/80">{t('findings.why')}</dt><dd dir="auto">{finding.why}</dd></div>
        <div><dt className="font-medium text-foreground/80">{t('findings.wrongIf')}</dt><dd dir="auto">{finding.wrongIf}</dd></div>
      </dl>
      {finding.downgraded && <p className="mt-2 flex items-start gap-1 text-xs text-warn"><CornerDownRight className="mt-0.5 h-3 w-3 rtl:-scale-x-100" aria-hidden="true" /><span dir="auto">{finding.downgraded}</span></p>}
      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
        <Link2 className="h-3 w-3" aria-hidden="true" />
        {used.length ? used.map((s) => <span key={s.id} className="rounded bg-muted px-1.5 py-0.5" dir="ltr">{s.id} · {t(`sourceKinds.${s.kind}`)}</span>) : <span>{t('findings.noSource')}</span>}
      </div>
    </li>
  );
}

export function FindingList({ findings, sources, empty }: { findings: Finding[]; sources?: Source[]; empty?: string }) {
  const { t } = useI18n();
  if (!findings.length) return <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{empty ?? t('states.emptyTitle')}</p>;
  return <ul className="grid gap-3 lg:grid-cols-2">{findings.map((f) => <FindingItem key={f.id} finding={f} sources={sources} />)}</ul>;
}

export function WarningList({ items, title }: { items: string[]; title?: string }) {
  const { t } = useI18n();
  if (!items.length) return null;
  return (
    <div className="rounded-lg border border-warn/30 bg-warn/5 p-4" role="note">
      <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-warn"><TriangleAlert className="h-4 w-4" aria-hidden="true" />{title ?? t('common.warnings')}</p>
      <ul className="list-disc space-y-1 ps-5 text-sm text-muted-foreground">
        {items.map((w) => <li key={w} dir="auto">{w}</li>)}
      </ul>
    </div>
  );
}
