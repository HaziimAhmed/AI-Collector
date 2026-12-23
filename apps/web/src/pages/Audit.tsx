import { useState } from 'react';
import { errorText, useBi, useCore } from '@/core/react';
import { INTEGRATIONS } from '@/core/integrations';
import { PROVIDERS } from '@/core/router';
import { SKILL_LIBRARY, isOperational } from '@/core/skills';
import { AGENTS } from '@/core/agents';
import { useI18n } from '@/lib/i18n';
import { PageHeader, SectionTitle } from '@/components/common/PageHeader';
import { Notice } from '@/components/common/Kit';
import { StatCard } from '@/components/common/StatCard';
import { EmptyState } from '@/components/common/States';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { apiMode } from '@/api';
import { EngineApprovalsCard, EngineAuditCard } from '@/components/bridge/EngineStore';

export default function Audit() {
  const core = useCore();
  const b = useBi();
  const { formatDate } = useI18n();
  const [error, setError] = useState('');
  const approvals = core.approvals();
  const audit = core.audit();
  const enabled = core.enabledSkills();
  const decide = (id: string, d: 'approved-recorded' | 'rejected') => { setError(''); try { core.decideApproval(id, d); } catch (e) { setError(errorText(e, b)); } };

  return (
    <>
      <PageHeader simulated={false} title={b('Monitoring, approvals and audit', 'المراقبة والموافقات والتدقيق')} description={b('Pending approvals, the local audit log and the honest health of every part.', 'الموافقات المعلّقة وسجل التدقيق المحلي والحالة الصادقة لكل جزء.')} />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={b('Connected providers', 'المزودون المتصلون')} value={0} hint={b(`${PROVIDERS.length} known, none connected`, `${PROVIDERS.length} معروفة، لا شيء متصل`)} />
        <StatCard label={b('Operational integrations', 'التكاملات العاملة')} value={0} hint={b(`${INTEGRATIONS.length} in the directory`, `${INTEGRATIONS.length} في الدليل`)} />
        <StatCard label={b('Skills running here', 'مهارات تعمل هنا')} value={SKILL_LIBRARY.filter((s) => isOperational(s, enabled)).length} hint={b('Internal skills the owner enabled', 'مهارات داخلية فعّلها المالك')} />
        <StatCard label={b('Live agents', 'وكلاء أحياء')} value={0} hint={b(`${AGENTS.length} defined, all simulated`, `${AGENTS.length} معرّفًا، كلهم محاكون`)} />
      </div>
      {apiMode() === 'http' && (
        <div className="mb-6 grid gap-4 lg:grid-cols-2"><EngineAuditCard /><EngineApprovalsCard /></div>
      )}
      <SectionTitle>{b('Approval queue', 'قائمة الموافقات')}</SectionTitle>
      <Notice className="mb-3">{b('Approving here only records your decision. With no backend, nothing is connected, installed, sent or changed. Ad actions are never approved inside this app.', 'الموافقة هنا تسجّل قرارك فقط. بدون خادم خلفي لا يُربط أو يُثبَّت أو يُرسل أو يُغيَّر شيء. لا تُعتمد إجراءات الإعلانات داخل هذا التطبيق أبدًا.')}</Notice>
      {error && <p role="alert" className="mb-2 text-sm text-bad">{error}</p>}
      {!approvals.length ? <EmptyState title={b('No requests', 'لا طلبات')} description={b('Requests appear when someone asks to connect a service or change a permission.', 'تظهر الطلبات عندما يطلب أحد ربط خدمة أو تغيير صلاحية.')} /> : (
        <Card><CardContent className="p-0"><ul className="divide-y text-sm" data-testid="approvals">{approvals.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-2 px-5 py-3">
            <Badge variant="outline" dir="ltr">{a.kind}</Badge>
            <span className="min-w-0 flex-1">{a.title}{a.scopes.length ? <span className="text-xs text-muted-foreground"> · {a.scopes.join('; ')}</span> : null}</span>
            <span className="text-xs text-muted-foreground">{a.requestedBy} · {formatDate(a.at)}</span>
            <Badge variant={a.status === 'pending' ? 'warn' : a.status === 'rejected' ? 'bad' : 'secondary'} dir="ltr">{a.status}</Badge>
            {a.status === 'pending' && core.check('approval.decide').allowed && (<>
              <Button size="sm" variant="outline" onClick={() => decide(a.id, 'approved-recorded')}>{b('Record approval', 'سجّل الموافقة')}</Button>
              <Button size="sm" variant="ghost" onClick={() => decide(a.id, 'rejected')}>{b('Reject', 'ارفض')}</Button>
            </>)}
          </li>
        ))}</ul></CardContent></Card>
      )}
      <SectionTitle>{b('Audit log (this profile, this device)', 'سجل التدقيق (هذا الملف، هذا الجهاز)')}</SectionTitle>
      {!audit.length ? <EmptyState title={b('Nothing logged yet', 'لم يُسجَّل شيء بعد')} /> : (
        <Card><CardContent className="p-0"><ul className="divide-y text-sm" data-testid="audit-log">{audit.slice(0, 200).map((e) => (
          <li key={e.id} className="flex flex-wrap items-center gap-2 px-5 py-2">
            <span className="w-36 shrink-0 text-xs text-muted-foreground">{formatDate(e.at, { dateStyle: 'short', timeStyle: 'short' })}</span>
            <Badge variant={e.outcome === 'denied' || e.outcome === 'refused' ? 'bad' : 'muted'} dir="ltr">{e.outcome}</Badge>
            <span dir="ltr" className="font-mono text-xs">{e.action}</span>
            <span className="min-w-0 flex-1 truncate">{e.target}</span>
            {e.detail && <span className="w-full text-xs text-muted-foreground">{e.detail}</span>}
          </li>
        ))}</ul></CardContent></Card>
      )}
      <p className="mt-3 text-xs text-muted-foreground">{b('This log lives in the browser and can be cleared by anyone with access to it. A tamper-resistant audit log needs the backend.', 'هذا السجل في المتصفح ويمكن لأي شخص لديه وصول مسحه. سجل التدقيق المقاوم للتلاعب يحتاج الخادم الخلفي.')}</p>
    </>
  );
}
