import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { errorText, useBi, useCore } from '@/core/react';
import { SKILL_LIBRARY, SKILL_STATUSES, isOperational, type LibrarySkill } from '@/core/skills';
import { AGENTS } from '@/core/agents';
import { PageHeader } from '@/components/common/PageHeader';
import { Notice, OfficialLink, Select, StatusBadge } from '@/components/common/Kit';
import { EmptyState } from '@/components/common/States';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { EngineSkillsCard } from './Engine';

const SOURCES: { value: string; en: string; ar: string }[] = [
  { value: 'all', en: 'All sources', ar: 'كل المصادر' },
  { value: 'engine-foundation', en: 'Engine foundation methods', ar: 'أساليب المحرك المعتمدة' },
  { value: 'engine-module', en: 'Engine code modules', ar: 'وحدات شيفرة المحرك' },
  { value: 'app-internal', en: 'Built in this app', ar: 'مبنية في هذا التطبيق' },
  { value: 'claude-code-local', en: 'Claude Code on this computer', ar: 'Claude Code على هذا الجهاز' },
  { value: 'third-party', en: 'Third-party candidates (not installed)', ar: 'مرشحون من جهات خارجية (غير مثبتة)' },
];

function SkillCard({ s }: { s: LibrarySkill }) {
  const core = useCore();
  const b = useBi();
  const [error, setError] = useState('');
  const enabled = core.enabledSkills();
  const agents = AGENTS.filter((a) => a.skills.includes(s.id));
  const operational = isOperational(s, enabled);
  const canToggle = s.source === 'app-internal' && core.check('skill.toggle').allowed;
  return (
    <Card data-testid="skill-card" data-skill={s.id}>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0"><CardTitle dir="ltr" className="text-start">{s.name}</CardTitle><CardDescription>{s.description}</CardDescription></div>
          <div className="flex flex-wrap gap-1"><StatusBadge status={s.status} />{operational && <Badge variant="good">{b('Runs here', 'يعمل هنا')}</Badge>}</div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-xs">
        <dl className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
          <div><dt className="text-muted-foreground">{b('Source', 'المصدر')}</dt><dd dir="ltr" className="break-all">{/^https:/.test(s.location) ? <OfficialLink href={s.location} checkedOn={s.checkedOn} /> : s.location}</dd></div>
          <div><dt className="text-muted-foreground">{b('Licence', 'الترخيص')}</dt><dd>{s.license}</dd></div>
          <div><dt className="text-muted-foreground">{b('Version / maintenance', 'الإصدار / الصيانة')}</dt><dd>{s.version} · {s.maintenance}</dd></div>
          <div><dt className="text-muted-foreground">{b('Permissions needed', 'الصلاحيات المطلوبة')}</dt><dd dir="ltr">{s.permissions.join(', ') || 'unknown'}</dd></div>
          <div><dt className="text-muted-foreground">{b('Dependencies', 'الاعتماديات')}</dt><dd>{s.dependencies.join(', ') || '—'}</dd></div>
          <div><dt className="text-muted-foreground">{b('Compatibility', 'التوافق')}</dt><dd>{s.compatibility}</dd></div>
          <div><dt className="text-muted-foreground">{b('Security review', 'المراجعة الأمنية')}</dt><dd dir="ltr">{s.securityReview}</dd></div>
          <div><dt className="text-muted-foreground">{b('Tests', 'الاختبارات')}</dt><dd>{s.tests}</dd></div>
          <div className="sm:col-span-2"><dt className="text-muted-foreground">{b('Compatible agents', 'الوكلاء المتوافقون')}</dt><dd>{agents.length ? agents.map((a) => a.name).join(', ') : '—'}</dd></div>
          <div className="sm:col-span-2"><dt className="text-muted-foreground">{b('Evidence', 'الدليل')} ({s.checkedOn})</dt><dd>{s.evidence}</dd></div>
          {s.rejectedReason && <div className="sm:col-span-2"><dt className="text-muted-foreground">{b('Rejected because', 'رُفض لأن')}</dt><dd className="text-bad">{s.rejectedReason}</dd></div>}
        </dl>
        {s.source === 'app-internal' && (
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={!!enabled[s.id]} disabled={!canToggle} aria-label={b(`Enable ${s.name}`, `تفعيل ${s.name}`)}
              onCheckedChange={(on) => { try { core.setSkillEnabled(s.id, on); } catch (e) { setError(errorText(e, b)); } }} />
            {enabled[s.id] ? b('Enabled by the owner', 'مفعّلة من المالك') : b('Disabled until the owner enables it', 'معطّلة حتى يفعّلها المالك')}
          </label>
        )}
        {s.source === 'third-party' && s.status !== 'Rejected' && (
          <p className="text-muted-foreground">{b('Nothing was downloaded or run. Installing it needs your explicit approval of this skill and version, then a review of its files in an isolated environment.', 'لم يُنزَّل أو يُشغَّل شيء. تثبيتها يحتاج موافقتك الصريحة على هذه المهارة وإصدارها، ثم مراجعة ملفاتها في بيئة معزولة.')}</p>
        )}
        {error && <p role="alert" className="text-bad">{error}</p>}
      </CardContent>
    </Card>
  );
}

export default function Skills() {
  const b = useBi();
  const [source, setSource] = useState('all');
  const [status, setStatus] = useState('all');
  const [q, setQ] = useState('');
  const list = useMemo(() => SKILL_LIBRARY.filter((s) => (source === 'all' || s.source === source) && (status === 'all' || s.status === status)
    && `${s.name} ${s.description} ${s.id} ${s.departments.join(' ')}`.toLowerCase().includes(q.trim().toLowerCase())), [source, status, q]);
  const counts = SKILL_STATUSES.map((st) => [st, SKILL_LIBRARY.filter((s) => s.status === st).length] as const).filter(([, n]) => n);
  return (
    <>
      <PageHeader simulated={false} title={b('Skills library', 'مكتبة المهارات')} description={b('One library for every agent and department. Each skill shows its real source, licence, permissions, tests and whether it can actually run here.', 'مكتبة واحدة لكل الوكلاء والأقسام. تُظهر كل مهارة مصدرها الحقيقي وترخيصها وصلاحياتها واختباراتها وهل يمكن تشغيلها هنا فعلًا.')} />
      <Notice className="mb-4">
        <p>{b('Unknown code is never installed automatically. Third-party skills were only read on their public pages; none goes past "Under Review" without your explicit approval.', 'لا تُثبَّت شيفرة مجهولة تلقائيًا أبدًا. قُرئت مهارات الجهات الخارجية من صفحاتها العامة فقط، ولا تتجاوز أي منها "قيد المراجعة" دون موافقتك الصريحة.')}</p>
        <p className="text-xs text-muted-foreground" dir="ltr">{counts.map(([st, n]) => `${st}: ${n}`).join(' · ')}</p>
      </Notice>
      <div className="mb-4"><EngineSkillsCard /></div>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className="relative"><Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="ps-8" aria-label={b('Search skills', 'ابحث عن مهارة')} placeholder={b('Search skills', 'ابحث عن مهارة')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Select label={b('Source', 'المصدر')} value={source} onChange={setSource} options={SOURCES.map((s) => ({ value: s.value, label: b(s.en, s.ar) }))} />
        <Select label={b('Status', 'الحالة')} value={status} onChange={setStatus} options={[{ value: 'all', label: b('All statuses', 'كل الحالات') }, ...SKILL_STATUSES.map((s) => ({ value: s, label: s }))]} />
      </div>
      {!list.length ? <EmptyState title={b('No skill matches', 'لا توجد مهارة مطابقة')} /> : <div className="grid gap-4 xl:grid-cols-2">{list.map((s) => <SkillCard key={s.id} s={s} />)}</div>}
    </>
  );
}
