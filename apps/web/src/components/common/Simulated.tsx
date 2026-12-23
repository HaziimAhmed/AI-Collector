import { Cpu, FlaskConical, Radio } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { apiMode } from '@/api';
import type { ResultKind } from '@/api/types';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

/**
 * The kind of the data screens show when no specific result is passed:
 * demo in demo mode, engine-placeholder in engine mode. Never Live by default:
 * Live is shown only for a result that the API layer classified as live.
 */
export const defaultResultKind = (): ResultKind => (apiMode() === 'mock' ? 'demo' : 'engine-placeholder');

const STYLE: Record<ResultKind, { icon: typeof FlaskConical; cls: string; label: 'common.resultDemo' | 'common.resultEngine' | 'common.resultLive'; hint: 'common.resultDemoHint' | 'common.resultEngineHint' | 'common.resultLiveHint' }> = {
  demo: { icon: FlaskConical, cls: 'border-warn/40 bg-sim text-sim-foreground', label: 'common.resultDemo', hint: 'common.resultDemoHint' },
  'engine-placeholder': { icon: Cpu, cls: 'border-primary/40 bg-accent text-accent-foreground', label: 'common.resultEngine', hint: 'common.resultEngineHint' },
  live: { icon: Radio, cls: 'border-good/50 bg-good/10 text-good', label: 'common.resultLive', hint: 'common.resultLiveHint' },
};

/** The honest label of a result: demo data, engine output with placeholder agents, or Live. */
export function ResultBadge({ kind, className }: { kind: ResultKind; className?: string }) {
  const { t } = useI18n();
  const s = STYLE[kind];
  const Icon = s.icon;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          data-testid={kind === 'demo' ? 'simulated-badge' : `result-badge-${kind}`}
          data-kind={kind}
          className={cn('inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide', s.cls, className)}
        >
          <Icon className="h-3 w-3" aria-hidden="true" />
          {t(s.label)}
        </span>
      </TooltipTrigger>
      <TooltipContent>{t(s.hint)}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The visible mark on every block of non-live data. Kept under its old name so
 * existing screens keep working; `kind` makes the label exact.
 */
export function SimulatedBadge({ className, show = true, kind }: { className?: string; show?: boolean; kind?: ResultKind }) {
  if (!show) return null;
  return <ResultBadge kind={kind ?? defaultResultKind()} className={className} />;
}
