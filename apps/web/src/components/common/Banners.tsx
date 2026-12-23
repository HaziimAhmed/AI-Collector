import { Hand, ShieldCheck } from 'lucide-react';
import { apiMode } from '@/api';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/** States the safety position of the app: simulated, nothing live, nothing published or spent. */
export function SafetyBanner({ className }: { className?: string }) {
  const { t } = useI18n();
  return (
    <div className={cn('flex items-start gap-3 rounded-lg border border-primary/25 bg-accent/60 p-4 text-sm', className)} role="note">
      <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
      <div>
        {/* Engine mode shows the owner's saved engine results, not invented demo data. */}
        <p className="font-semibold text-accent-foreground">{t(apiMode() === 'http' ? 'safety.engineTitle' : 'safety.title')}</p>
        <p className="mt-0.5 text-muted-foreground">{t(apiMode() === 'http' ? 'safety.engineBody' : 'safety.body')}</p>
      </div>
    </div>
  );
}

/** The Meta Ads approval rule, shown wherever advice could be mistaken for action. */
export function ApprovalNote({ className }: { className?: string }) {
  const { t } = useI18n();
  return (
    <div className={cn('flex items-start gap-3 rounded-lg border border-warn/30 bg-warn/5 p-4 text-sm', className)} role="note">
      <Hand className="mt-0.5 h-5 w-5 shrink-0 text-warn" aria-hidden="true" />
      <div>
        <p className="font-semibold">{t('approval.title')}</p>
        <p className="mt-0.5 text-muted-foreground">{t('approval.body')}</p>
      </div>
    </div>
  );
}
