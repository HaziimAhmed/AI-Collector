import { Globe, Lock, Megaphone, PlugZap, Wallet } from 'lucide-react';
import type { Permissions } from '@/api/types';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const ICONS = { web: Globe, spend: Wallet, publish: Megaphone, external: PlugZap } as const;

/** Shows each permission exactly as the registry sets it. All are OFF in this build. */
export function PermissionPills({ permissions, className }: { permissions: Permissions; className?: string }) {
  const { t } = useI18n();
  return (
    <ul className={cn('flex flex-wrap gap-1.5', className)} aria-label={t('agents.permissions')}>
      {(Object.keys(ICONS) as (keyof Permissions)[]).map((key) => {
        const Icon = ICONS[key];
        const on = permissions[key] as boolean;
        return (
          <li key={key} className="inline-flex items-center gap-1 rounded-md border bg-muted/50 px-1.5 py-0.5 text-[11px] text-muted-foreground" data-permission={key} data-on={on}>
            <Icon className="h-3 w-3" aria-hidden="true" />
            {t(`permissions.${key}`)}
            <span className={cn('font-semibold', on ? 'text-bad' : 'text-muted-foreground')}>{on ? t('common.on') : t('common.off')}</span>
            <Lock className="h-3 w-3 opacity-60" aria-hidden="true" />
          </li>
        );
      })}
    </ul>
  );
}
