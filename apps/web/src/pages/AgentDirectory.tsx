import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useBi, useCore } from '@/core/react';
import { AGENTS, DEPARTMENTS, type AgentProfile } from '@/core/agents';
import { requestAgentPermission, LEVELS, type Level } from '@/core/permissions';
import { useI18n } from '@/lib/i18n';
import { PageHeader } from '@/components/common/PageHeader';
import { Notice, Select } from '@/components/common/Kit';
import { EmptyState } from '@/components/common/States';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EngineTeam } from './Agents';
import { RegistryCheck } from '@/components/bridge/RegistryCheck';

function sourceText(a: AgentProfile) {
  switch (a.source.kind) {
    case 'engine-role': return `engine role: ${a.source.ref}`;
    case 'engine-foundation': return `engine foundation agent: ${a.source.ref}`;
    case 'global-agent': return `global agent: ~/.claude/agents/${a.source.ref}.md`;
    default: return 'new definition';
  }
}

function Profile({ a }: { a: AgentProfile }) {
  const core = useCore();
  const b = useBi();
  const { locale } = useI18n();
  const [level, setLevel] = useState<Level>('edit');
  const [result, setResult] = useState('');
  const user = core.currentUser();
  const ask = (asAgent: boolean) => {
    const out = requestAgentPermission(a, level, asAgent ? { kind: 'agent', id: a.id } : { kind: 'user', id: user!.id, role: user!.role });
    core.log('permission.request', `${a.id} → ${level}`, out.result === 'refused' ? 'refused' : 'recorded', out.reason);
    if (out.result === 'approval-requested') core.requestApproval({ kind: 'permission-change', title: `Give ${a.name} "${level}"`, target: a.id, scopes: [level] });
    setResult(out.reason);
  };
  return (
    <div className="space-y-3 text-sm">
      <p>{a.mission}</p>
      <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
        <div><dt className="text-xs text-muted-foreground">{b('Responsibilities', 'المسؤوليات')}</dt><dd><ul className="list-disc ps-5">{a.responsibilities.map((r) => <li key={r}>{r}</li>)}</ul></dd></div>
        <div><dt className="text-xs text-muted-foreground">{b('Measurable output', 'المخرج القابل للقياس')}</dt><dd>{a.measurableOutput}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{b('Task types', 'أنواع المهام')}</dt><dd dir="ltr">{a.taskTypes.join(', ')}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{b('Skills', 'المهارات')}</dt><dd dir="ltr">{a.skills.join(', ')}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{b('Inputs', 'المدخلات')}</dt><dd>{a.inputs.join('; ')}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{b('Tools and permissions', 'الأدوات والصلاحيات')}</dt><dd>{a.tools.join(', ')} · <span dir="ltr">{a.permissions.join(', ')}</span></dd></div>
        <div><dt className="text-xs text-muted-foreground">{b('Never allowed', 'غير مسموح أبدًا')}</dt><dd dir="ltr" data-testid="forbidden">{a.forbidden.join(', ')}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{b('Model needs', 'متطلبات النموذج')}</dt><dd>{a.model.needs} — {a.model.note}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{b('Depends on', 'يعتمد على')}</dt><dd dir="ltr">{a.dependencies.join(', ') || '—'}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{b('Quality standards', 'معايير الجودة')}</dt><dd>{a.quality.join('; ')}</dd></div>
        <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">{b('Limitations', 'القيود')}</dt><dd>{a.limitations.join(' ')}</dd></div>
        {a.mergedFrom && <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">{b('Merged from (same job)', 'مدمج من (نفس الوظيفة)')}</dt><dd>{a.mergedFrom.join(', ')}</dd></div>}
        {a.also && <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">{b('Also linked', 'مرتبط أيضًا')}</dt><dd dir="ltr">{a.also.join(', ')}</dd></div>}
      </dl>
      <div className="rounded-md border p-3">
        <p className="mb-2 text-xs font-medium">{b('Permission change (test the rules)', 'تغيير الصلاحيات (اختبر القواعد)')}</p>
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-52"><Select label={b('Level', 'المستوى')} value={level} onChange={(v) => setLevel(v as Level)} options={LEVELS.map((l) => ({ value: l, label: l }))} /></div>
          <Button size="sm" variant="outline" onClick={() => ask(true)} data-testid="agent-self-grant">{b('Agent asks for itself', 'الوكيل يطلب لنفسه')}</Button>
          <Button size="sm" variant="outline" disabled={!user} onClick={() => ask(false)}>{b('Owner requests it', 'المالك يطلبها')}</Button>
        </div>
        {result && <p role="status" className="mt-2 text-sm" data-testid="permission-result">{result}</p>}
      </div>
      <p className="text-xs text-muted-foreground" dir="ltr">{a.id} · v{a.version} · {sourceText(a)} · {locale === 'ar' ? 'محاكاة فقط' : a.runState}</p>
    </div>
  );
}

function Directory() {
  const b = useBi();
  const { locale } = useI18n();
  const [dept, setDept] = useState('all');
  const [origin, setOrigin] = useState('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const list = useMemo(() => AGENTS.filter((a) => (dept === 'all' || a.department === dept) && (origin === 'all' || a.status === origin)
    && `${a.name} ${a.nameAr} ${a.mission} ${a.specialisation} ${a.id}`.toLowerCase().includes(q.trim().toLowerCase())), [dept, origin, q]);
  const existing = AGENTS.filter((a) => a.status === 'existing').length;
  return (
    <>
      <Notice className="mb-4">{b(`${AGENTS.length} agents in ${DEPARTMENTS.length} departments: ${existing} reuse an existing definition (engine role, engine foundation agent or global agent) and ${AGENTS.length - existing} are new definitions. None is a live AI agent: with no provider connected, their work is simulated and labelled.`,
        `${AGENTS.length} وكيلًا في ${DEPARTMENTS.length} قسمًا: ${existing} يعيد استخدام تعريف موجود و${AGENTS.length - existing} تعريفات جديدة. لا يوجد وكيل حي: بدون مزود متصل يكون عملهم محاكى وموسومًا.`)}</Notice>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className="relative"><Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="ps-8" placeholder={b('Search agents', 'ابحث عن وكيل')} aria-label={b('Search agents', 'ابحث عن وكيل')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Select label={b('Department', 'القسم')} value={dept} onChange={setDept} options={[{ value: 'all', label: b('All departments', 'كل الأقسام') }, ...DEPARTMENTS.map((d) => ({ value: d.id, label: locale === 'ar' ? d.nameAr : d.name }))]} />
        <Select label={b('Origin', 'الأصل')} value={origin} onChange={setOrigin} options={[{ value: 'all', label: b('Existing and new', 'الموجود والجديد') }, { value: 'existing', label: b('Reuses an existing agent', 'يعيد استخدام وكيل موجود') }, { value: 'new', label: b('New definition', 'تعريف جديد') }]} />
      </div>
      {!list.length ? <EmptyState title={b('No agent matches', 'لا يوجد وكيل مطابق')} /> : (
        <div className="grid gap-3 lg:grid-cols-2" data-testid="agent-directory">
          {list.map((a) => (
            <Card key={a.id} data-testid="directory-agent">
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div><CardTitle>{locale === 'ar' ? a.nameAr : a.name}</CardTitle><CardDescription>{a.specialisation} · {locale === 'ar' ? DEPARTMENTS.find((d) => d.id === a.department)!.nameAr : DEPARTMENTS.find((d) => d.id === a.department)!.name}</CardDescription></div>
                  <div className="flex gap-1"><Badge variant={a.status === 'new' ? 'warn' : 'secondary'}>{a.status === 'new' ? b('New', 'جديد') : b('Existing', 'موجود')}</Badge><Badge variant="muted">{b('Simulated', 'محاكى')}</Badge></div>
                </div>
              </CardHeader>
              <CardContent>
                {open === a.id ? <Profile a={a} /> : <p className="line-clamp-2 text-sm text-muted-foreground">{a.mission}</p>}
                <Button variant="link" size="sm" className="px-0" aria-expanded={open === a.id} onClick={() => setOpen(open === a.id ? null : a.id)}>{open === a.id ? b('Hide profile', 'إخفاء الملف') : b('Full profile', 'الملف الكامل')}</Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

export default function AgentDirectory() {
  const b = useBi();
  return (
    <>
      <PageHeader title={b('Agents', 'الوكلاء')} description={b('One directory for every department, plus the engine\'s twelve-agent marketing team.', 'دليل واحد لكل الأقسام، بالإضافة إلى فريق التسويق المكوّن من اثني عشر وكيلًا في المحرك.')} />
      <Tabs defaultValue="directory">
        <TabsList className="mb-4">
          <TabsTrigger value="directory">{b('Agent directory', 'دليل الوكلاء')}</TabsTrigger>
          <TabsTrigger value="engine">{b('Engine marketing team', 'فريق التسويق في المحرك')}</TabsTrigger>
        </TabsList>
        <TabsContent value="directory"><Directory /></TabsContent>
        <TabsContent value="engine"><div className="mb-4"><RegistryCheck /></div><EngineTeam /></TabsContent>
      </Tabs>
    </>
  );
}
