import { BadgeCheck, FlaskConical, HelpCircle, ShieldCheck } from 'lucide-react';
import type { Confidence, EvidenceLabel } from '@/api/types';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

// Fill colours: the validated reference palette, slots 1-4 in this order (passes the
// colour-blind checks for adjacent marks). Text uses a darker "ink" of the same hue.
export const LABEL_STYLE: Record<EvidenceLabel, { color: string; ink: string; icon: typeof BadgeCheck; key: 'fact' | 'platform' | 'inference' | 'assumption' }> = {
  'Verified Fact': { color: 'var(--label-fact)', ink: 'var(--label-fact-ink)', icon: BadgeCheck, key: 'fact' },
  'Platform-Verified Option': { color: 'var(--label-platform)', ink: 'var(--label-platform-ink)', icon: ShieldCheck, key: 'platform' },
  'Research-Based Inference': { color: 'var(--label-inference)', ink: 'var(--label-inference-ink)', icon: FlaskConical, key: 'inference' },
  'Unverified Assumption': { color: 'var(--label-assumption)', ink: 'var(--label-assumption-ink)', icon: HelpCircle, key: 'assumption' },
};

/** Shows the engine's label text exactly; in Arabic the translation is added, never substituted. */
export function EvidenceLabelBadge({ label, className }: { label: EvidenceLabel; className?: string }) {
  const { t, locale } = useI18n();
  const style = LABEL_STYLE[label];
  const Icon = style.icon;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn('inline-flex max-w-full shrink-0 flex-wrap items-center gap-x-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold', className)}
          style={{ color: style.ink, borderColor: `color-mix(in srgb, ${style.color} 35%, transparent)`, backgroundColor: `color-mix(in srgb, ${style.color} 10%, transparent)` }}
        >
          <Icon className="h-3 w-3" aria-hidden="true" />
          <span lang="en" dir="ltr">{label}</span>
          {locale === 'ar' && <span className="font-normal opacity-80">· {t(`labels.${style.key}.name`)}</span>}
        </span>
      </TooltipTrigger>
      <TooltipContent>{t(`labels.${style.key}.rule`)}</TooltipContent>
    </Tooltip>
  );
}

export function ConfidenceBadge({ value }: { value: Confidence }) {
  const { t } = useI18n();
  const bars = value === 'high' ? 3 : value === 'medium' ? 2 : 1;
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground" title={t('common.confidence')}>
      <span className="flex items-end gap-0.5" aria-hidden="true">
        {[1, 2, 3].map((i) => (
          <span key={i} className={cn('w-1 rounded-sm', i <= bars ? 'bg-foreground/70' : 'bg-muted-foreground/25')} style={{ height: 4 + i * 3 }} />
        ))}
      </span>
      {t(`confidence.${value}`)}
    </span>
  );
}
