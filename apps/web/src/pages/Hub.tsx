// AI Hub: one view of the whole chain for every agent profile:
//   department -> agent -> engine role (runnable or catalogue only) -> connector -> status.
// The connector column is read live from the bridge (GET /connector/status) when the bridge
// runs. Every status is honest: nothing here is "live", because no AI provider is connected.
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Lock, Network } from 'lucide-react';
import { bridge } from '@/api/bridge/bridgeClient';
import { useBi } from '@/core/react';
import { useI18n } from '@/lib/i18n';
import { AGENTS, DEPARTMENTS, engineRoleOf, isRunnable, type AgentProfile } from '@/core/agents';
import { INTEGRATIONS } from '@/core/integrations';
import { useBridgeState } from '@/components/bridge/BridgeParts';
import { PageHeader } from '@/components/common/PageHeader';
import { Notice } from '@/components/common/Kit';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

type B = (en: string, ar: string) => string;
export type HubStatus = 'mock-runnable' | 'mock-bridge-down' | 'catalogue-only';

/** The honest status of one agent in this build. Never "live". */
export function hubStatus(a: AgentProfile, bridgeConnected: boolean): HubStatus {
  if (!isRunnable(a)) return 'catalogue-only';
  return bridgeConnected ? 'mock-runnable' : 'mock-bridge-down';
}

const STATUS_TEXT: Record<HubStatus, [string, string]> = {
  'mock-runnable': ['Runs with the stand-in provider (simulated)', 'يعمل بالمزوّد البديل (محاكاة)'],
  'mock-bridge-down': ['Runnable when the engine bridge is started', 'قابل للتشغيل عند تشغيل جسر المحرك'],
  'catalogue-only': ['Catalogue only: no engine role yet', 'في الدليل فقط: لا دور له في المحرك بعد'],
};

function Summary({ b, connected, provider }: { b: B; connected: boolean; provider: string }) {
  const runnable = AGENTS.filter(isRunnable).length;
  const ai = INTEGRATIONS.filter((i) => i.category === 'ai');
  return (
    <div className="grid gap-3 sm:grid-cols-4" data-testid="hub-summary">
      <Card><CardContent className="pt-4 text-sm"><p className="text-2xl font-semibold" data-testid="hub-agents">{AGENTS.length}</p>{b('agent profiles', 'ملف وكيل')}</CardContent></Card>
      <Card><CardContent className="pt-4 text-sm"><p className="text-2xl font-semibold" data-testid="hub-runnable">{runnable}</p>{b('can run (simulated)', 'يمكن تشغيلها (محاكاة)')}</CardContent></Card>
      <Card><CardContent className="pt-4 text-sm"><p className="text-2xl font-semibold" data-testid="hub-provider" dir="ltr">{provider}</p>{connected ? b('connector provider (stand-in)', 'مزوّد الموصل (بديل)') : b('engine bridge not running', 'جسر المحرك لا يعمل')}</CardContent></Card>
      <Card><CardContent className="pt-4 text-sm"><p className="text-2xl font-semibold" data-testid="hub-live">0 / {ai.length}</p>{b('real AI providers connected', 'مزوّدو ذكاء اصطناعي حقيقيون متصلون')}</CardContent></Card>
    </div>
  );
}

export default function Hub() {
  const b = useBi();
  const { locale } = useI18n();
  const { connected } = useBridgeState();
  const status = useQuery({ queryKey: ['bridge', 'connector-status'], queryFn: () => bridge.connectorStatus(), enabled: connected, retry: false });
  const provider = connected && status.data ? `${status.data.data.provider} · ${status.data.data.model}` : '—';
  return (
    <div className="space-y-6">
      <PageHeader title={b('AI Hub', 'مركز الذكاء الاصطناعي')} description={b('Every agent, the engine role it runs as, the connector it would use, and its real status.', 'كل وكيل، ودوره في المحرك، والموصل الذي سيستخدمه، وحالته الحقيقية.')} />
      <Notice tone="warn" className="flex items-start gap-2">
        <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span data-testid="hub-lock">{b('No real AI provider is connected. Runnable agents use the engine\'s stand-in provider and every result is labelled simulated. Real providers need the owner\'s Stage 2 approval, a key on a server, and a per-call approval.',
          'لا يوجد مزوّد ذكاء اصطناعي حقيقي متصل. الوكلاء القابلون للتشغيل يستخدمون المزوّد البديل في المحرك، وكل نتيجة موسومة بأنها محاكاة. المزوّدون الحقيقيون يحتاجون موافقة المالك على المرحلة 2، ومفتاحًا على خادم، وموافقة لكل طلب.')}</span>
      </Notice>
      <Summary b={b} connected={connected} provider={provider} />
      <p className="text-sm">
        <Link className="underline" to="/orchestrator">{b('Delegate work to the team (simulated run)', 'وزّع العمل على الفريق (تشغيل محاكى)')}</Link>{' · '}
        <Link className="underline" to="/connector">{b('Try the connector (stand-in)', 'جرّب الموصل (بديل)')}</Link>{' · '}
        <Link className="underline" to="/integrations">{b('All integrations and their status', 'كل التكاملات وحالتها')}</Link>
      </p>
      {DEPARTMENTS.map((d) => {
        const agents = AGENTS.filter((a) => a.department === d.id);
        if (!agents.length) return null;
        return (
          <Card key={d.id} data-testid={`hub-dept-${d.id}`}>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base"><Network className="h-4 w-4" aria-hidden="true" />{locale === 'ar' ? d.nameAr : d.name}</CardTitle>
              <CardDescription>{b(`${agents.length} agent(s)`, `${agents.length} وكيل`)}</CardDescription>
            </CardHeader>
            <CardContent>
              <table className="w-full text-sm">
                <thead><tr className="text-start text-xs text-muted-foreground">
                  <th className="py-1 text-start">{b('Agent', 'الوكيل')}</th><th className="text-start">{b('Engine role', 'الدور في المحرك')}</th><th className="text-start">{b('Connector', 'الموصل')}</th><th className="text-start">{b('Status', 'الحالة')}</th>
                </tr></thead>
                <tbody>
                  {agents.map((a) => {
                    const s = hubStatus(a, connected);
                    return (
                      <tr key={a.id} className="border-t" data-testid={`hub-agent-${a.id}`} data-status={s}>
                        <td className="py-1.5">{locale === 'ar' ? a.nameAr : a.name}</td>
                        <td dir="ltr">{engineRoleOf(a) ?? '—'}</td>
                        <td dir="ltr">{isRunnable(a) ? (connected ? provider : 'mock') : '—'}</td>
                        <td><Badge variant={s === 'mock-runnable' ? 'default' : 'secondary'}>{b(...STATUS_TEXT[s])}</Badge></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
