import { CircleCheck, CircleSlash, Eye } from 'lucide-react';
import type { Decision } from '@/api/types';
import { useI18n } from '@/lib/i18n';
import { Badge } from '@/components/ui/badge';

/** The orchestrator's decision. Even the best outcome only means "ready for the owner to review". */
export function DecisionBadge({ decision }: { decision: Decision }) {
  const { t } = useI18n();
  if (decision === 'blocked') return <Badge variant="bad"><CircleSlash />{t('decision.blocked')}</Badge>;
  if (decision === 'owner-review') return <Badge variant="warn"><Eye />{t('decision.owner-review')}</Badge>;
  return <Badge variant="good"><CircleCheck />{t('decision.ready-for-owner-review')}</Badge>;
}
