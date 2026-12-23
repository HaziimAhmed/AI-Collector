// Shared pieces for screens that show data from the local engine bridge.
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { UseQueryResult } from '@tanstack/react-query';
import { AlertTriangle, Loader2, PlugZap, RefreshCw } from 'lucide-react';
import { ApiError } from '@/api/client';
import type { BridgeAnswer } from '@/api/bridge/bridgeClient';
import { useBridgeStatus } from '@/hooks/useBridge';
import { useBi } from '@/core/react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

export type BridgeState = 'checking' | 'connected' | 'not-running' | 'refused' | 'timeout' | 'unexpected';

export function bridgeState(q: UseQueryResult<unknown>): BridgeState {
  if (q.isSuccess) return 'connected';
  if (q.isPending) return 'checking';
  const e = q.error;
  if (e instanceof ApiError) {
    if (e.code === 'unavailable') return 'timeout';
    if (e.code === 'version-mismatch') return 'unexpected';
    if (e.code === 'not-connected' && /refused/.test(e.message)) return 'refused';
  }
  return 'not-running';
}

export function useBridgeState() {
  const q = useBridgeStatus();
  return { query: q, state: bridgeState(q), connected: q.isSuccess };
}

const shortCommit = (c: string | null | undefined) => (c ? c.slice(0, 7) : 'unknown');

/** The header pill: live connection state of the bridge, refreshed every 15 seconds. */
export function BridgeIndicator() {
  const b = useBi();
  const { query, state } = useBridgeState();
  const text: Record<BridgeState, string> = {
    checking: b('Checking engine bridge…', 'جارٍ فحص جسر المحرك…'),
    connected: b(`Engine connected · ${shortCommit(query.data?.data.engineCommit)} · Stage ${query.data?.data.approvedStage ?? '?'}`, `المحرك متصل · ${shortCommit(query.data?.data.engineCommit)} · المرحلة ${query.data?.data.approvedStage ?? '?'}`),
    'not-running': b('Engine bridge not running', 'جسر المحرك لا يعمل'),
    refused: b('Engine bridge refused this app', 'جسر المحرك رفض هذا التطبيق'),
    timeout: b('Engine bridge not answering', 'جسر المحرك لا يستجيب'),
    unexpected: b('Engine bridge sent an unexpected answer', 'أرسل جسر المحرك ردًا غير متوقع'),
  };
  return (
    <Link to="/engine" data-testid="bridge-indicator" data-state={state}
      className="hidden shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs text-muted-foreground hover:bg-accent sm:inline-flex">
      <span className={cn('h-2 w-2 rounded-full', state === 'connected' ? 'bg-good' : state === 'checking' ? 'bg-muted-foreground/50' : 'bg-bad')} aria-hidden="true" />
      <span dir="auto">{text[state]}</span>
    </Link>
  );
}

/** What to show while the bridge is not connected. */
export function BridgeDown({ state, error, onRetry, compact }: { state: BridgeState; error?: unknown; onRetry?: () => void; compact?: boolean }) {
  const b = useBi();
  if (state === 'checking') return <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{b('Checking the engine bridge…', 'جارٍ فحص جسر المحرك…')}</p>;
  const title: Record<Exclude<BridgeState, 'checking' | 'connected'>, string> = {
    'not-running': b('The engine bridge is not running', 'جسر المحرك لا يعمل'),
    refused: b('The engine bridge refused this app', 'جسر المحرك رفض هذا التطبيق'),
    timeout: b('The engine bridge did not answer in time', 'لم يستجب جسر المحرك في الوقت المحدد'),
    unexpected: b('The engine bridge sent an answer this app does not understand', 'أرسل جسر المحرك ردًا لا يفهمه هذا التطبيق'),
  };
  const hint: Record<Exclude<BridgeState, 'checking' | 'connected'>, string> = {
    'not-running': b('Open a terminal in the apps/web folder and run: npm run bridge. It is checked again every 15 seconds.', 'افتح نافذة أوامر في مجلد apps/web وشغّل: npm run bridge. يُعاد الفحص كل 15 ثانية.'),
    refused: b('The bridge answers only the app opened at http://localhost:8080. Open the app at that exact address.', 'يجيب الجسر فقط على التطبيق المفتوح على http://localhost:8080. افتح التطبيق على هذا العنوان بالضبط.'),
    timeout: b('Restart the bridge (Ctrl+C, then npm run bridge).', 'أعد تشغيل الجسر (Ctrl+C ثم npm run bridge).'),
    unexpected: b('The app and the bridge may be different versions. Nothing from the answer is shown.', 'قد يكون التطبيق والجسر بإصدارين مختلفين. لا يُعرض شيء من الرد.'),
  };
  const s = state as Exclude<BridgeState, 'checking' | 'connected'>;
  return (
    <Card role="alert" data-testid="bridge-down" data-state={state} className={cn('flex flex-col gap-2 border-bad/30', compact ? 'p-4' : 'items-center px-6 py-10 text-center')}>
      <p className="flex items-center gap-2 font-semibold">{state === 'not-running' ? <PlugZap className="h-5 w-5 text-bad" /> : <AlertTriangle className="h-5 w-5 text-bad" />}{title[s]}</p>
      <p className="max-w-xl text-sm text-muted-foreground">{hint[s]}</p>
      {error instanceof Error && <p className="max-w-xl text-xs text-muted-foreground" dir="ltr">{error.message}</p>}
      <p className="text-xs text-muted-foreground">{b('No demo data is shown instead.', 'لا تُعرض بيانات تجريبية بدلًا منها.')}</p>
      {onRetry && <div><Button variant="outline" size="sm" onClick={onRetry}><RefreshCw /> {b('Check again', 'افحص مجددًا')}</Button></div>}
    </Card>
  );
}

/** One short line for a section while the bridge is not connected; the full explanation is on the Engine bridge page. */
export function BridgeDownLine({ state }: { state: BridgeState }) {
  const b = useBi();
  if (state === 'checking') return <BridgeDown state={state} />;
  return (
    <p role="status" data-testid="bridge-down" data-state={state} className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      <PlugZap className="h-4 w-4 text-bad" />
      {state === 'not-running' ? b('The engine bridge is not running (start it with npm run bridge). No demo data is shown instead.', 'جسر المحرك لا يعمل (شغّله بـ npm run bridge). لا تُعرض بيانات تجريبية بدلًا منها.') : b('The engine bridge is not available. No demo data is shown instead.', 'جسر المحرك غير متاح. لا تُعرض بيانات تجريبية بدلًا منها.')}
      <Link to="/engine" className="underline">{b('Details', 'التفاصيل')}</Link>
    </p>
  );
}

/** Renders one bridge query: waits for the bridge, then loading, error or data. */
export function BridgeView<T>({ connected, state, statusError, onRetry, query, children, compact }: {
  connected: boolean; state: BridgeState; statusError?: unknown; onRetry?: () => void;
  query: UseQueryResult<BridgeAnswer<T>>; children: (data: T) => ReactNode; compact?: boolean;
}) {
  const b = useBi();
  if (!connected && compact) return <BridgeDownLine state={state} />;
  if (!connected) return <BridgeDown state={state} error={statusError} onRetry={onRetry} />;
  if (query.isPending) return <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{b('Reading from the engine…', 'جارٍ القراءة من المحرك…')}</p>;
  if (query.isError) return <BridgeDown state={bridgeState(query as UseQueryResult<unknown>)} error={query.error} onRetry={() => query.refetch()} compact />;
  return <>{children(query.data.data)}</>;
}

/** The label every bridge-backed card carries. Bridge data is engine data with placeholder agents, never live. */
export function EngineDataBadge() {
  const b = useBi();
  return <Badge variant="outline" data-testid="engine-data-badge">{b('From the engine via the bridge · not live', 'من المحرك عبر الجسر · ليس مباشرًا')}</Badge>;
}
