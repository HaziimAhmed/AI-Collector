import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { errorText, useBi, useCore } from '@/core/react';
import { CATEGORIES, INTEGRATIONS, STATUSES, type Integration } from '@/core/integrations';
import { PageHeader } from '@/components/common/PageHeader';
import { Notice, OfficialLink, Select, StatusBadge } from '@/components/common/Kit';
import { EmptyState } from '@/components/common/States';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const CAT: Record<string, [string, string]> = {
  ai: ['AI providers', 'مزودو الذكاء الاصطناعي'], marketing: ['Marketing and ads', 'التسويق والإعلانات'], crm: ['CRM and support', 'إدارة العملاء والدعم'],
  ecommerce: ['E-commerce', 'التجارة الإلكترونية'], productivity: ['Productivity', 'الإنتاجية'],
};

function IntegrationCard({ i }: { i: Integration }) {
  const core = useCore();
  const b = useBi();
  const [msg, setMsg] = useState('');
  const pending = core.approvals().some((a) => a.target === i.id && a.status === 'pending');
  const request = () => {
    try {
      core.requestApproval({ kind: 'account-connection', title: `Connect ${i.name}`, target: i.id, scopes: i.minimumAccess });
      setMsg(b('Request recorded for the owner. Nothing was connected and no permission was granted.', 'سُجّل الطلب للمالك. لم يتم ربط أي شيء ولم تُمنح أي صلاحية.'));
    } catch (e) { setMsg(errorText(e, b)); }
  };
  return (
    <Card data-testid="integration-card" data-status={i.status}>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><CardTitle dir="ltr" className="text-start">{i.name}</CardTitle><CardDescription>{i.purpose}</CardDescription></div>
          <div className="flex flex-wrap gap-1"><StatusBadge status={i.status} /><Badge variant="outline">{i.kind === 'local-tool' ? b('Local tool', 'أداة محلية') : b('Cloud service', 'خدمة سحابية')}</Badge></div>
        </div>
      </CardHeader>
      <CardContent className="space-y-2 text-xs">
        <dl className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
          <div><dt className="text-muted-foreground">{b('Official provider', 'المزود الرسمي')}</dt><dd>{i.provider}</dd></div>
          <div><dt className="text-muted-foreground">{b('Official docs', 'الوثائق الرسمية')}</dt><dd>{i.docs ? <OfficialLink href={i.docs} checkedOn={i.checkedOn} /> : b('Not verified', 'لم يتم التحقق')}</dd></div>
          {i.sdkOrCli && <div><dt className="text-muted-foreground">SDK / CLI</dt><dd dir="ltr">{i.sdkOrCli}</dd></div>}
          <div><dt className="text-muted-foreground">{b('Price model', 'نموذج التسعير')}</dt><dd dir="ltr">{i.pricing}</dd></div>
          <div className="sm:col-span-2"><dt className="text-muted-foreground">{b('Minimum access needed', 'أقل صلاحية مطلوبة')}</dt><dd>{i.minimumAccess.join('; ')} <span className="text-muted-foreground">({b('exact scope names to confirm in the docs', 'تُؤكَّد أسماء النطاقات من الوثائق')})</span></dd></div>
          <div className="sm:col-span-2"><dt className="text-muted-foreground">{b('Setup steps', 'خطوات الإعداد')}</dt><dd><ol className="list-decimal ps-5">{i.setup.map((s) => <li key={s}>{s}</li>)}</ol></dd></div>
          <div><dt className="text-muted-foreground">{b('Depends on', 'يعتمد على')}</dt><dd>{i.dependsOn.length ? i.dependsOn.map((d) => (d === 'backend' ? b('a backend server (not built)', 'خادم خلفي (غير مبني)') : d)).join(', ') : '—'}</dd></div>
          {i.note && <div className="sm:col-span-2"><dt className="text-muted-foreground">{b('Note', 'ملاحظة')}</dt><dd>{i.note}</dd></div>}
        </dl>
        {i.kind === 'cloud-service' && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button size="sm" variant="outline" disabled={pending || !core.check('approval.request').allowed} onClick={request}>{pending ? b('Request pending', 'الطلب قيد الانتظار') : b('Request connection', 'اطلب الربط')}</Button>
            {msg && <span role="status">{msg}</span>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function Integrations() {
  const b = useBi();
  const [cat, setCat] = useState('all');
  const [status, setStatus] = useState('all');
  const [q, setQ] = useState('');
  const list = useMemo(() => INTEGRATIONS.filter((i) => (cat === 'all' || i.category === cat) && (status === 'all' || i.status === status)
    && `${i.name} ${i.provider} ${i.purpose}`.toLowerCase().includes(q.trim().toLowerCase())), [cat, status, q]);
  return (
    <>
      <PageHeader simulated={false} title={b('Integrations and connectors', 'التكاملات والموصلات')}
        description={b('The official directory and connector marketplace in one catalogue. Every link was opened and dated. Skills live in the Skills library.', 'الدليل الرسمي وسوق الموصلات في كتالوج واحد. فُتح كل رابط وسُجّل تاريخه. المهارات في مكتبة المهارات.')} />
      <Notice tone="warn" className="mb-4">
        <p>{b('Nothing is connected. Connected, Tested and Operational cannot be true until a backend server exists with OAuth apps and encrypted, server-side credential storage. Keys never go in this app or in GitHub.', 'لا يوجد أي ربط. لا يمكن أن تكون الحالات "متصل" أو "مُختبر" أو "يعمل" صحيحة قبل وجود خادم خلفي بتطبيقات OAuth وتخزين مشفّر لبيانات الدخول على الخادم. لا توضع المفاتيح في هذا التطبيق ولا في GitHub.')}</p>
        <p>{b('There is no brokerage, exchange or wallet connector. The connectors Claude uses while building (Meta Ads, Gmail, Drive) belong to Claude, not to this app.', 'لا يوجد موصل لوسطاء أو منصات تداول أو محافظ. الموصلات التي يستخدمها Claude أثناء البناء تخص Claude وليس هذا التطبيق.')}</p>
      </Notice>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className="relative"><Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="ps-8" aria-label={b('Search integrations', 'ابحث في التكاملات')} placeholder={b('Search integrations', 'ابحث في التكاملات')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Select label={b('Category', 'الفئة')} value={cat} onChange={setCat} options={[{ value: 'all', label: b('All categories', 'كل الفئات') }, ...CATEGORIES.map((c) => ({ value: c, label: b(...CAT[c]) }))]} />
        <Select label={b('Status', 'الحالة')} value={status} onChange={setStatus} options={[{ value: 'all', label: b('All statuses', 'كل الحالات') }, ...STATUSES.map((s) => ({ value: s, label: s }))]} />
      </div>
      {!list.length ? <EmptyState title={b('No integration matches', 'لا يوجد تكامل مطابق')} /> : <div className="grid gap-4 xl:grid-cols-2">{list.map((i) => <IntegrationCard key={i.id} i={i} />)}</div>}
    </>
  );
}
