import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { FolderKanban, Plus, Trash2, Upload } from 'lucide-react';
import { errorText, useBi, useCore } from '@/core/react';
import { DOMAIN_IDS, type DomainId } from '@/core/core';
import { DOMAINS, domainById } from '@/core/domains';
import { AGENTS, DEPARTMENTS, agentById } from '@/core/agents';
import { EVIDENCE_LABELS, type EvidenceLabel } from '@/api/types';
import { useI18n } from '@/lib/i18n';
import { PageHeader, SectionTitle } from '@/components/common/PageHeader';
import { Field, LocalOnlyBadge, Notice, Select } from '@/components/common/Kit';
import { EvidenceLabelBadge } from '@/components/common/EvidenceLabel';
import { EmptyState } from '@/components/common/States';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input, Textarea } from '@/components/ui/input';
import { apiMode } from '@/api';
import { EngineProjectPicker } from '@/components/bridge/EngineStore';
import { EngineBackupsCard, EngineProjectsManager } from '@/components/bridge/EngineProjectsManager';

function Projects() {
  const core = useCore();
  const b = useBi();
  const { locale } = useI18n();
  const client = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [domain, setDomain] = useState<DomainId>('marketing');
  const [error, setError] = useState('');
  const active = core.activeProject();
  const canCreate = core.check('project.create').allowed;

  const switchTo = (id: string) => { core.setActiveProject(id); client.resetQueries(); };
  const create = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      core.createProject({ name, description, domain });
      client.resetQueries();
      setName(''); setDescription('');
    } catch (err) { setError(errorText(err, b)); }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader><CardTitle>{b('Your projects', 'مشاريعك')}</CardTitle><CardDescription>{b('Each project is a separate workspace. Data never mixes between projects or profiles.', 'كل مشروع مساحة عمل منفصلة، ولا تختلط البيانات بين المشاريع أو الملفات.')}</CardDescription></CardHeader>
        <CardContent>
          <ul className="divide-y text-sm" data-testid="project-list">
            {core.projects().map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 py-2">
                <FolderKanban className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-[8rem] flex-1 break-words font-medium">{p.name}</span>
                <Badge variant="outline">{(locale === 'ar' ? domainById(p.domain)?.nameAr : domainById(p.domain)?.name) ?? p.domain}</Badge>
                {p.demo && <Badge variant="warn">{b('Demo data', 'بيانات تجريبية')}</Badge>}
                {p.id === active?.id ? <Badge>{b('Active', 'نشط')}</Badge> : <Button size="sm" variant="outline" onClick={() => switchTo(p.id)}>{b('Open', 'فتح')}</Button>}
                {!p.demo && core.check('project.delete').allowed && (
                  <Button size="icon" variant="ghost" aria-label={b(`Delete ${p.name}`, `حذف ${p.name}`)} onClick={() => { if (window.confirm(b('Delete this project and its local data from this browser?', 'حذف هذا المشروع وبياناته المحلية من هذا المتصفح؟'))) { core.deleteProject(p.id); client.resetQueries(); } }}>
                    <Trash2 />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{b('New project', 'مشروع جديد')}</CardTitle><CardDescription>{b('A new project starts empty. Nothing is copied from earlier projects.', 'يبدأ المشروع الجديد فارغًا، ولا يُنسخ شيء من المشاريع السابقة.')}</CardDescription></CardHeader>
        <CardContent>
          {!canCreate ? <Notice>{b('Your profile is read-only.', 'ملفك للقراءة فقط.')}</Notice> : (
            <form className="space-y-3" onSubmit={create} noValidate>
              <Field label={b('Name', 'الاسم')} htmlFor="p-name"><Input id="p-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></Field>
              <Field label={b('Workspace domain', 'مجال مساحة العمل')} htmlFor="p-domain">
                <Select id="p-domain" value={domain} onChange={(v) => setDomain(v as DomainId)} options={DOMAIN_IDS.map((id) => ({ value: id, label: (locale === 'ar' ? domainById(id)?.nameAr : domainById(id)?.name) ?? id }))} />
              </Field>
              <Field label={b('Description (no personal data)', 'الوصف (بدون بيانات شخصية)')} htmlFor="p-desc"><Textarea id="p-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={2} /></Field>
              {error && <p role="alert" className="text-sm text-bad">{error}</p>}
              <Button type="submit"><Plus />{b('Create project', 'إنشاء المشروع')}</Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function DomainPanel({ domainId }: { domainId: DomainId }) {
  const b = useBi();
  const { locale } = useI18n();
  const navigate = useNavigate();
  const d = domainById(domainId)!;
  const director = agentById(d.director)!;
  const agents = AGENTS.filter((a) => d.departments.includes(a.department));
  return (
    <Card>
      <CardHeader>
        <CardTitle>{locale === 'ar' ? d.nameAr : d.name}</CardTitle>
        <CardDescription>{b('Director', 'المدير')}: <strong>{locale === 'ar' ? director.nameAr : director.name}</strong> · {b(`${agents.length} agents in ${d.departments.length} departments`, `${agents.length} وكيلًا في ${d.departments.length} أقسام`)}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="flex flex-wrap gap-1">{d.departments.map((id) => { const dep = DEPARTMENTS.find((x) => x.id === id)!; return <Badge key={id} variant="secondary">{locale === 'ar' ? dep.nameAr : dep.name}</Badge>; })}</div>
        {d.rule && <Notice tone="warn">{locale === 'ar' ? d.ruleAr : d.rule}</Notice>}
        <div>
          <p className="mb-2 font-medium">{b('Project templates', 'قوالب المشاريع')}</p>
          <div className="flex flex-wrap gap-2">
            {d.templates.map((t) => (
              <Button key={t.id} variant="outline" size="sm" onClick={() => navigate('/orchestrator', { state: { objective: t.objective, domain: d.id } })}>{locale === 'ar' ? t.titleAr : t.title}</Button>
            ))}
            {d.lab && <Button asChild size="sm" variant="ghost"><Link to={d.lab}>{b('Open the lab', 'افتح المختبر')}</Link></Button>}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function Knowledge() {
  const core = useCore();
  const b = useBi();
  const { formatDate } = useI18n();
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [url, setUrl] = useState('');
  const [fileName, setFileName] = useState<string | undefined>();
  const [label, setLabel] = useState<EvidenceLabel>('Unverified Assumption');
  const [error, setError] = useState('');
  const items = core.knowledge();

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 200_000) { setError(b('Files up to 200 KB only.', 'الملفات حتى 200 كيلوبايت فقط.')); return; }
    if (!/\.(txt|md|csv)$/i.test(f.name)) { setError(b('Text, Markdown or CSV files only.', 'ملفات نصية أو Markdown أو CSV فقط.')); return; }
    setContent(await f.text());
    setFileName(f.name);
    if (!title) setTitle(f.name);
  };
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      core.addKnowledge({ title, content, label, kind: fileName ? 'file' : url ? 'link' : 'note', url: url || undefined, fileName });
      setTitle(''); setContent(''); setUrl(''); setFileName(undefined);
    } catch (err) { setError(errorText(err, b)); }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2">{b('Add to project knowledge', 'أضف إلى معرفة المشروع')} <LocalOnlyBadge text={b('Stays on this device', 'يبقى على هذا الجهاز')} /></CardTitle>
          <CardDescription>{b('Files are read in your browser and never uploaded. Every item keeps who added it and its evidence label.', 'تُقرأ الملفات في متصفحك ولا تُرفع أبدًا. يحتفظ كل عنصر بمن أضافه وبتصنيف الدليل.')}</CardDescription></CardHeader>
        <CardContent>
          {!core.check('knowledge.add').allowed ? <Notice>{b('Your profile is read-only.', 'ملفك للقراءة فقط.')}</Notice> : (
            <form className="space-y-3" onSubmit={add} noValidate>
              <Field label={b('Title', 'العنوان')} htmlFor="k-title"><Input id="k-title" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
              <Field label={b('Content or notes', 'المحتوى أو الملاحظات')} htmlFor="k-content"><Textarea id="k-content" rows={4} value={content} onChange={(e) => setContent(e.target.value)} /></Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={b('Source link (optional, https)', 'رابط المصدر (اختياري، https)')} htmlFor="k-url"><Input id="k-url" dir="ltr" value={url} onChange={(e) => setUrl(e.target.value)} /></Field>
                <Field label={b('Evidence label', 'تصنيف الدليل')} htmlFor="k-label"><Select id="k-label" value={label} onChange={(v) => setLabel(v as EvidenceLabel)} options={EVIDENCE_LABELS.map((l) => ({ value: l, label: l }))} /></Field>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-primary"><Upload className="h-4 w-4" />{b('Or read a .txt, .md or .csv file', 'أو اقرأ ملف ‎.txt أو ‎.md أو ‎.csv')}
                <input type="file" accept=".txt,.md,.csv" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} /></label>
              {fileName && <p className="text-xs text-muted-foreground" dir="ltr">{fileName}</p>}
              {error && <p role="alert" className="text-sm text-bad">{error}</p>}
              <Button type="submit">{b('Add', 'إضافة')}</Button>
            </form>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{b('Knowledge in this project', 'المعرفة في هذا المشروع')}</CardTitle></CardHeader>
        <CardContent>
          {!items.length ? <p className="text-sm text-muted-foreground">{b('Nothing yet. This project started empty.', 'لا شيء بعد. بدأ هذا المشروع فارغًا.')}</p> : (
            <ul className="space-y-3 text-sm" data-testid="knowledge-list">
              {items.map((k) => (
                <li key={k.id} className="rounded-md border p-3">
                  <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{k.title}</span><EvidenceLabelBadge label={k.label} /></div>
                  <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-muted-foreground">{k.content}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{b('Added by', 'أضافه')} {k.source.by} · {formatDate(k.at)}{k.source.url ? <> · <span dir="ltr">{k.source.url}</span> ({b('checked', 'تم التحقق')} {k.source.checkedOn})</> : null}{k.source.fileName ? <> · <span dir="ltr">{k.source.fileName}</span></> : null}</p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function TaskLog() {
  const core = useCore();
  const b = useBi();
  const { formatDate, locale } = useI18n();
  const tasks = core.tasks();
  if (!tasks.length) return <EmptyState title={b('No tasks yet', 'لا مهام بعد')} description={b('Plan an objective with the Chief Orchestrator to create tasks.', 'خطط لهدف مع المنسق الرئيسي لإنشاء المهام.')} action={<Button asChild size="sm"><Link to="/orchestrator">{b('Open the orchestrator', 'افتح المنسق')}</Link></Button>} />;
  return (
    <Card><CardContent className="p-0">
      <ul className="divide-y text-sm" data-testid="task-log">
        {tasks.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center gap-2 px-5 py-3">
            <span className="min-w-0 flex-1">{t.title}</span>
            <span className="text-xs text-muted-foreground">{t.agents.map((id) => (locale === 'ar' ? agentById(id)?.nameAr : agentById(id)?.name) ?? id).join(', ')}</span>
            <Badge variant={t.status === 'simulated-done' ? 'secondary' : t.status === 'blocked' ? 'bad' : 'warn'} dir="ltr">{t.status}</Badge>
            <span className="text-xs text-muted-foreground">{formatDate(t.at)}</span>
          </li>
        ))}
      </ul>
    </CardContent></Card>
  );
}

export default function Workspace() {
  const core = useCore();
  const b = useBi();
  const project = core.activeProject();
  return (
    <>
      <PageHeader title={b('Workspace', 'مساحة العمل')} simulated={false}
        description={b('Projects, the domain workspace, project knowledge and the task log. Everything here is stored only in this browser.', 'المشاريع ومساحة المجال ومعرفة المشروع وسجل المهام. كل ما هنا محفوظ في هذا المتصفح فقط.')} />
      <Notice className="mb-6">{b('Data stays on this device until a real backend exists. There is no sync between devices yet.', 'تبقى البيانات على هذا الجهاز حتى يوجد خادم خلفي حقيقي. لا توجد مزامنة بين الأجهزة بعد.')}</Notice>
      {apiMode() === 'http' && (
        <div className="mb-6 space-y-6">
          <EngineProjectPicker />
          <div className="grid gap-6 xl:grid-cols-2"><EngineProjectsManager /><EngineBackupsCard /></div>
        </div>
      )}
      <Projects />
      {project && (
        <>
          <SectionTitle>{b('Domain workspace', 'مساحة المجال')}</SectionTitle>
          <DomainPanel domainId={project.domain} />
          <SectionTitle>{b('Project knowledge', 'معرفة المشروع')}</SectionTitle>
          <Knowledge />
          <SectionTitle>{b('Agent task log', 'سجل مهام الوكلاء')}</SectionTitle>
          <TaskLog />
        </>
      )}
      <SectionTitle>{b('All domain workspaces', 'كل مساحات المجالات')}</SectionTitle>
      <p className="mb-3 text-sm text-muted-foreground">{b('One workspace module, configured per domain. Create a project in a domain to work in it.', 'وحدة مساحة عمل واحدة تُضبط لكل مجال. أنشئ مشروعًا في مجال للعمل فيه.')}</p>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {DOMAINS.map((d) => <DomainMini key={d.id} id={d.id} />)}
      </div>
    </>
  );
}

function DomainMini({ id }: { id: DomainId }) {
  const { locale } = useI18n();
  const d = domainById(id)!;
  const director = agentById(d.director)!;
  return (
    <Card className="p-4 text-sm">
      <p className="font-medium">{locale === 'ar' ? d.nameAr : d.name}</p>
      <p className="mt-1 text-xs text-muted-foreground">{locale === 'ar' ? director.nameAr : director.name}</p>
    </Card>
  );
}
