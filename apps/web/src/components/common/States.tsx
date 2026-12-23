import type { ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AlertTriangle, FolderPlus, Inbox, Lock, PlugZap, RefreshCw, ShieldAlert } from 'lucide-react';
import { ApiError } from '@/api';
import { NoProjectError } from '@/api/client';
import type { ApiResult } from '@/api/types';
import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export function LoadingState({ rows = 3, className }: { rows?: number; className?: string }) {
  const { t } = useI18n();
  return (
    <div role="status" aria-live="polite" className={cn('space-y-4', className)}>
      <span className="sr-only">{t('states.loading')}</span>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24" />)}
      </div>
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-40" />)}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useI18n();
  if (error instanceof NoProjectError) {
    return (
      <Card className="flex flex-col items-center gap-3 border-dashed px-6 py-12 text-center" data-testid="no-project">
        <div className="rounded-full bg-muted p-3 text-muted-foreground"><FolderPlus className="h-6 w-6" aria-hidden="true" /></div>
        <h3 className="text-base font-semibold">{t('states.noProjectTitle')}</h3>
        <p className="max-w-md text-sm text-muted-foreground">{t('states.noProjectBody')}</p>
        <Button asChild><Link to="/analysis">{t('states.noProjectAction')}</Link></Button>
      </Card>
    );
  }
  const apiError = error instanceof ApiError ? error : null;
  const kind = errorKind(error);
  const title = apiError ? t(`errors.${apiError.code}`) : t('errors.unknown');
  const Icon = KIND_ICON[kind];
  return (
    <Card role="alert" data-testid={`error-${kind}`} className="flex flex-col items-center gap-3 border-bad/30 px-6 py-12 text-center">
      <div className="rounded-full bg-bad/10 p-3 text-bad"><Icon className="h-6 w-6" aria-hidden="true" /></div>
      <h3 className="text-base font-semibold">{title}</h3>
      {kind !== 'other' && <p className="max-w-md text-sm">{t(`errorHelp.${kind}`)}</p>}
      <p className="max-w-md text-sm text-muted-foreground" dir="auto">{error instanceof Error ? error.message : String(error)}</p>
      {apiError?.details.length ? (
        <ul className="max-w-md list-disc space-y-1 ps-5 text-start text-xs text-muted-foreground">
          {apiError.details.slice(0, 6).map((d) => <li key={d} dir="ltr">{d}</li>)}
        </ul>
      ) : null}
      {onRetry && <Button variant="outline" size="sm" onClick={onRetry}><RefreshCw /> {t('states.retry')}</Button>}
    </Card>
  );
}

/** The three errors the owner can act on get their own icon and a 'what to do' line. */
export type ErrorKind = 'not-connected' | 'locked' | 'privacy' | 'other';
export function errorKind(error: unknown): ErrorKind {
  if (!(error instanceof ApiError)) return 'other';
  return error.code === 'not-connected' || error.code === 'locked' || error.code === 'privacy' ? error.code : 'other';
}
const KIND_ICON = { 'not-connected': PlugZap, locked: Lock, privacy: ShieldAlert, other: AlertTriangle } as const;

/** The same error, compact, for a button or a form: title, what to do, the bridge's message and reasons. */
export function ErrorNotice({ error, fallback, className }: { error: unknown; fallback: string; className?: string }) {
  const { t } = useI18n();
  if (!error) return null;
  const apiError = error instanceof ApiError ? error : null;
  const kind = errorKind(error);
  const Icon = KIND_ICON[kind];
  return (
    <div role="alert" data-testid={`error-${kind}`} className={cn('flex gap-2 rounded-md border border-bad/30 bg-bad/5 p-3 text-sm', className)}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-bad" aria-hidden="true" />
      <div className="min-w-0 space-y-1">
        <p className="font-semibold text-bad">{apiError ? t(`errors.${apiError.code}`) : fallback}</p>
        {kind !== 'other' && <p>{t(`errorHelp.${kind}`)}</p>}
        {apiError && <p className="break-words text-xs text-muted-foreground" dir="auto">{apiError.message}</p>}
        {apiError?.details.length ? (
          <ul className="list-disc space-y-0.5 ps-5 text-xs text-muted-foreground" dir="ltr">{apiError.details.slice(0, 20).map((d, i) => <li key={i} className="break-words">{d}</li>)}</ul>
        ) : null}
      </div>
    </div>
  );
}

export function EmptyState({ title, description, action, icon }: { title: string; description?: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <Card className="flex flex-col items-center gap-3 border-dashed px-6 py-12 text-center">
      <div className="rounded-full bg-muted p-3 text-muted-foreground">{icon ?? <Inbox className="h-6 w-6" aria-hidden="true" />}</div>
      <h3 className="text-base font-semibold">{title}</h3>
      {description && <p className="max-w-md text-sm text-muted-foreground">{description}</p>}
      {action}
    </Card>
  );
}

/** Renders loading, error, empty or the data of one query, the same way on every screen. */
export function QueryView<T>({ query, isEmpty, empty, children, loadingRows }: {
  query: UseQueryResult<ApiResult<T>>;
  isEmpty?: (data: T) => boolean;
  empty?: ReactNode;
  children: (data: T, result: ApiResult<T>) => ReactNode;
  loadingRows?: number;
}) {
  const { t } = useI18n();
  if (query.isPending) return <LoadingState rows={loadingRows} />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const result = query.data;
  if (isEmpty?.(result.data)) return <>{empty ?? <EmptyState title={t('states.emptyTitle')} description={t('states.emptyBody')} />}</>;
  return <>{children(result.data, result)}</>;
}
