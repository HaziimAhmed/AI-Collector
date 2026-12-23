import { useState } from 'react';
import { ClipboardCopy, Download, FileCheck2, Save, Wand2 } from 'lucide-react';
import { errorText, useBi, useCore } from '@/core/react';
import {
  ANGLE_LABELS, CTAS, IMAGE_DONT, LANGUAGES, checkVariant, ctaLabel, draftVariants, draftsToCsv, imageConcepts, isArabic, storyboard,
  variantAsText, type Brief, type Cta, type Language, type SavedDraft, type Variant,
} from '@/core/creative';
import { LIMITS } from '@/core/copy';
import { useI18n } from '@/lib/i18n';
import { PageHeader, SectionTitle } from '@/components/common/PageHeader';
import { Field, Notice, Select, SkillGate } from '@/components/common/Kit';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export default function Creative() {
  const core = useCore();
  const b = useBi();
  const { locale, formatDate } = useI18n();
  const [product, setProduct] = useState('');
  const [audience, setAudience] = useState('');
  const [benefit, setBenefit] = useState('');
  const [language, setLanguage] = useState<Language>('en');
  const [cta, setCta] = useState<Cta>('learn-more');
  const [verified, setVerified] = useState('');
  const [variants, setVariants] = useState<Variant[]>([]);
  const [selected, setSelected] = useState(0);
  const [msg, setMsg] = useState('');
  const drafts = core.copyDrafts<SavedDraft>();
  const verifiedNumbers = verified.split(',').map((s) => s.trim()).filter(Boolean);
  const brief: Brief = { product, audience, benefit, language, cta };

  const generate = () => {
    const v = draftVariants(brief);
    if (!v.length) { setMsg(b('Fill product, audience and benefit first.', 'املأ المنتج والجمهور والفائدة أولًا.')); return; }
    setVariants(v);
    setSelected(0);
    setMsg(b('Template drafts, not written by AI. Edit them, check them, then ask the owner.', 'مسودات من قوالب وليست بالذكاء الاصطناعي. حرّرها وافحصها ثم اعرضها على المالك.'));
  };
  const update = (i: number, patch: Partial<Variant>) => setVariants((vs) => vs.map((v, n) => (n === i ? { ...v, ...patch } : v)));
  const save = (v: Variant) => {
    const r = checkVariant(v, verifiedNumbers);
    if (r.verdict === 'block') { setMsg(b('This draft is blocked by the check. Fix the blocked items first; blocked copy is not saved.', 'هذه المسودة محجوبة بالفحص. أصلح البنود المحجوبة أولًا؛ النص المحجوب لا يُحفظ.')); return; }
    try {
      core.saveCopyDraft({ headline: v.headline, primaryText: v.primaryText, description: v.description, cta: v.cta, language: v.language, angle: v.angle, verdict: r.verdict });
      setMsg(b('Saved as a draft that needs owner approval. Nothing was published.', 'حُفظت كمسودة تحتاج موافقة المالك. لم يُنشر شيء.'));
    } catch (e) { setMsg(errorText(e, b)); }
  };
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setMsg(b('Copied.', 'تم النسخ.')); }
    catch { setMsg(b('Copy is not available here. Select the text and copy it by hand.', 'النسخ غير متاح هنا. حدّد النص وانسخه يدويًا.')); }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([draftsToCsv(drafts)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'creative-drafts.csv'; a.click();
    URL.revokeObjectURL(url);
  };

  const current = variants[selected];
  const scenes = current ? storyboard(brief, current) : [];
  const concepts = current ? imageConcepts(brief, current) : [];

  return (
    <>
      <PageHeader simulated={false} title={b('Creative studio', 'الاستوديو الإبداعي')}
        description={b('Ad copy in English, Modern Standard Arabic and Egyptian Arabic: four angles per brief, each checked automatically, with an image brief and a short-video storyboard.', 'نصوص إعلانية بالإنجليزية والعربية الفصحى والعربية المصرية: أربع زوايا لكل موجز، وكلٌّ منها يُفحص تلقائيًا، مع موجز للصورة ولوحة قصة لفيديو قصير.')} />
      <Notice className="mb-4">{b('These are template drafts, not written by AI. AI writing and image or video generation are not connected: they need a provider and the owner\'s Stage 2 approval. Today nothing is sent anywhere, and nothing is published from this app.', 'هذه مسودات من قوالب وليست بالذكاء الاصطناعي. الكتابة بالذكاء الاصطناعي وإنشاء الصور والفيديو غير متصلين: يحتاجان مزودًا وموافقة المالك على المرحلة 2. لا يُرسل شيء إلى أي جهة اليوم، ولا يُنشر شيء من هذا التطبيق.')}</Notice>
      <SkillGate skillId="copy-compliance" name="Copy compliance check">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Wand2 className="h-4 w-4" />{b('Brief', 'الموجز')}</CardTitle>
            <CardDescription>{b('No names, phone numbers, e-mails or customer data.', 'بدون أسماء أو أرقام هواتف أو بريد إلكتروني أو بيانات عملاء.')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 md:grid-cols-3">
              <Field label={b('Product or offer', 'المنتج أو العرض')} htmlFor="c-p"><Input id="c-p" value={product} onChange={(e) => setProduct(e.target.value)} maxLength={80} dir="auto" /></Field>
              <Field label={b('Audience segment', 'شريحة الجمهور')} htmlFor="c-a"><Input id="c-a" value={audience} onChange={(e) => setAudience(e.target.value)} maxLength={80} dir="auto" /></Field>
              <Field label={b('Main benefit', 'الفائدة الرئيسية')} htmlFor="c-b"><Input id="c-b" value={benefit} onChange={(e) => setBenefit(e.target.value)} maxLength={80} dir="auto" /></Field>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <Field label={b('Language', 'اللغة')} htmlFor="c-lang" hint={b('Write the brief in the same language as the copy.', 'اكتب الموجز بنفس لغة النص.')}>
                <Select id="c-lang" value={language} onChange={(v) => setLanguage(v as Language)} options={LANGUAGES.map((l) => ({ value: l.value, label: locale === 'ar' ? l.ar : l.en }))} />
              </Field>
              <Field label={b('Button', 'الزر')} htmlFor="c-cta" hint={b('Confirm the exact buttons in Ads Manager.', 'تأكد من الأزرار المتاحة في مدير الإعلانات.')}>
                <Select id="c-cta" value={cta} onChange={(v) => setCta(v as Cta)} options={CTAS.map((c) => ({ value: c, label: ctaLabel(c, isArabic(language) ? language : 'en') }))} />
              </Field>
              <Field label={b('Numbers you have verified with a source (comma separated)', 'أرقام تحققت منها بمصدر (مفصولة بفواصل)')} htmlFor="c-v">
                <Input id="c-v" value={verified} onChange={(e) => setVerified(e.target.value)} dir="ltr" />
              </Field>
            </div>
            <Button onClick={generate} data-testid="draft-variants"><Wand2 />{b('Draft 4 variants', 'صِغ 4 صيغ')}</Button>
            {msg && <p role="status" className="text-sm text-muted-foreground">{msg}</p>}
          </CardContent>
        </Card>

        {variants.length > 0 && (
          <>
            <SectionTitle>{b('Variants: edit, check, save', 'الصيغ: حرّر وافحص واحفظ')}</SectionTitle>
            <div className="grid gap-4 lg:grid-cols-2">
              {variants.map((v, i) => {
                const r = checkVariant(v, verifiedNumbers);
                return (
                  <Card key={v.angle} data-testid={`variant-${v.angle}`} className={i === selected ? 'ring-1 ring-ring' : ''}>
                    <CardHeader>
                      <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                        <FileCheck2 className="h-4 w-4" />{b(ANGLE_LABELS[v.angle].en, ANGLE_LABELS[v.angle].ar)}
                        <Badge variant={r.verdict === 'pass' ? 'good' : r.verdict === 'revise' ? 'warn' : 'bad'} dir="ltr" data-testid={`verdict-${v.angle}`}>{r.verdict}</Badge>
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <Field label={b(`Headline (${v.headline.length}/${LIMITS.headline})`, `العنوان (${v.headline.length}/${LIMITS.headline})`)} htmlFor={`h-${v.angle}`}>
                        <Input id={`h-${v.angle}`} value={v.headline} onChange={(e) => update(i, { headline: e.target.value })} dir="auto" />
                      </Field>
                      <Field label={b(`Primary text (${v.primaryText.length}/${LIMITS.primaryText})`, `النص الأساسي (${v.primaryText.length}/${LIMITS.primaryText})`)} htmlFor={`t-${v.angle}`}>
                        <Textarea id={`t-${v.angle}`} rows={3} value={v.primaryText} onChange={(e) => update(i, { primaryText: e.target.value })} dir="auto" />
                      </Field>
                      <Field label={b('Description', 'الوصف')} htmlFor={`d-${v.angle}`}>
                        <Input id={`d-${v.angle}`} value={v.description} onChange={(e) => update(i, { description: e.target.value })} dir="auto" />
                      </Field>
                      <p className="text-sm text-muted-foreground">{b('Button', 'الزر')}: <span className="font-medium text-foreground" dir="auto">{ctaLabel(v.cta, v.language)}</span></p>
                      {r.issues.length > 0 && (
                        <ul className="space-y-1 text-sm" data-testid={`issues-${v.angle}`}>
                          {r.issues.map((x, n) => (
                            <li key={n} className="flex gap-2">
                              <Badge variant={x.severity === 'block' ? 'bad' : x.severity === 'warn' ? 'warn' : 'muted'} dir="ltr">{x.rule}</Badge>
                              <span>{x.message}{x.match ? <> <span dir="auto" className="font-medium">({x.match})</span></> : null}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="outline" onClick={() => save(v)} data-testid={`save-${v.angle}`}><Save />{b('Save draft', 'احفظ المسودة')}</Button>
                        <Button size="sm" variant="outline" onClick={() => copy(variantAsText(v))}><ClipboardCopy />{b('Copy text', 'انسخ النص')}</Button>
                        <Button size="sm" variant={i === selected ? 'default' : 'ghost'} onClick={() => setSelected(i)} aria-pressed={i === selected} data-testid={`use-${v.angle}`}>
                          {i === selected ? b('Used for the creative brief', 'مستخدمة في الموجز الإبداعي') : b('Use for the creative brief', 'استخدمها في الموجز الإبداعي')}
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>

            {current && (
              <div data-testid="creative-brief">
                <SectionTitle>{b('Creative brief', 'الموجز الإبداعي')}: {b(ANGLE_LABELS[current.angle].en, ANGLE_LABELS[current.angle].ar)}</SectionTitle>
                <Notice className="mb-3">{b('Template text, not AI. Give these to a designer or an image or video tool later. Nothing is generated here.', 'نصوص من قوالب وليست بالذكاء الاصطناعي. سلّمها لمصمم أو لأداة صور أو فيديو لاحقًا. لا يُنشأ شيء هنا.')}</Notice>
                <div className="grid gap-4 lg:grid-cols-3">
                  {concepts.map((c) => (
                    <Card key={c.id} data-testid="image-concept">
                      <CardHeader><CardTitle className="text-base">{b(c.title.en, c.title.ar)}</CardTitle></CardHeader>
                      <CardContent className="space-y-2 text-sm">
                        <p className="text-xs font-medium text-muted-foreground">{b('Image prompt (English)', 'وصف الصورة (بالإنجليزية)')}</p>
                        <p dir="ltr" className="rounded-md bg-muted p-2 text-left">{c.prompt}</p>
                        <p className="text-xs font-medium text-muted-foreground">{b('Text on the image', 'النص على الصورة')}</p>
                        <p dir="auto" className="rounded-md bg-muted p-2">{c.onImageText}</p>
                        <Button size="sm" variant="outline" onClick={() => copy(c.prompt)}><ClipboardCopy />{b('Copy prompt', 'انسخ الوصف')}</Button>
                      </CardContent>
                    </Card>
                  ))}
                </div>
                <Card className="mt-4">
                  <CardHeader><CardTitle className="text-base">{b('Do not', 'تجنّب')}</CardTitle></CardHeader>
                  <CardContent><ul className="list-disc space-y-1 ps-5 text-sm">{IMAGE_DONT.map((d, n) => <li key={n}>{b(d.en, d.ar)}</li>)}</ul></CardContent>
                </Card>

                <SectionTitle>{b('Video storyboard: 15 seconds, vertical (9:16)', 'لوحة قصة الفيديو: 15 ثانية، رأسي (9:16)')}</SectionTitle>
                <Card>
                  <CardContent className="p-0">
                    <Table data-testid="storyboard">
                      <TableHeader><TableRow>
                        <TableHead>{b('Seconds', 'الثواني')}</TableHead><TableHead>{b('What we see', 'ما يظهر')}</TableHead>
                        <TableHead>{b('Text on screen', 'النص على الشاشة')}</TableHead><TableHead>{b('Voice-over', 'التعليق الصوتي')}</TableHead>
                      </TableRow></TableHeader>
                      <TableBody>
                        {scenes.map((s) => (
                          <TableRow key={s.seconds}>
                            <TableCell dir="ltr" className="whitespace-nowrap">{s.seconds}</TableCell>
                            <TableCell>{s.visual[locale]}</TableCell>
                            <TableCell dir="auto">{s.onScreenText}</TableCell>
                            <TableCell dir="auto">{s.voiceover}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              </div>
            )}
          </>
        )}

        {drafts.length > 0 && (
          <>
            <SectionTitle extra={<Button size="sm" variant="outline" onClick={download} data-testid="download-csv"><Download />{b('Download CSV', 'نزّل CSV')}</Button>}>
              {b('Saved drafts in this project', 'المسودات المحفوظة في هذا المشروع')}
            </SectionTitle>
            <Card><CardContent className="p-0"><ul className="divide-y text-sm" data-testid="saved-drafts">{drafts.map((d) => (
              <li key={d.id} className="space-y-1 px-5 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium" dir="auto">{d.headline}</span>
                  <Badge variant="outline" dir="ltr">{d.verdict}</Badge>
                  {d.language && <Badge variant="muted" dir="ltr">{d.language}</Badge>}
                  <Badge variant="warn" dir="ltr">{d.status}</Badge>
                  <span className="text-xs text-muted-foreground">{formatDate(d.at)}</span>
                </div>
                <p className="text-muted-foreground" dir="auto">{d.primaryText}</p>
              </li>
            ))}</ul></CardContent></Card>
          </>
        )}
      </SkillGate>
    </>
  );
}
