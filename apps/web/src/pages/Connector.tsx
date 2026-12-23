// AI connector screen (MOCK ONLY). The owner previews the exact masked text, approves it,
// and the bridge runs the engine's stand-in provider. No AI service is called, no key is
// held, nothing is spent. The live lock is shown at all times. An approval works once, only
// for the text that was previewed, for 10 minutes.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Loader2, Lock, ShieldCheck } from 'lucide-react';
import { bridge, type ConnectorPreview } from '@/api/bridge/bridgeClient';
import { ApiError } from '@/api/client';
import { useBi } from '@/core/react';
import { PageHeader } from '@/components/common/PageHeader';
import { Notice } from '@/components/common/Kit';
import { BridgeDown, EngineDataBadge, useBridgeState } from '@/components/bridge/BridgeParts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';

const MAX_CHARS = 300;
const usd = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `$${n.toFixed(6).replace(/0+$/, '').replace(/\.$/, '.0')}`);

function Problem({ error }: { error: unknown }) {
  const b = useBi();
  if (!error) return null;
  const e = error instanceof ApiError ? error : null;
  const closed = e?.code === 'unavailable' && /spending book|store is closed/i.test(e.message);
  return (
    <div role="alert" data-testid="connector-error" className="rounded-md border border-bad/30 bg-bad/5 p-3 text-sm">
      <p className="font-semibold text-bad">{closed ? b('Nothing was sent: the local store is closed.', 'لم يُرسل شيء: المخزن المحلي مغلق.') : b('Nothing was sent.', 'لم يُرسل شيء.')}</p>
      <p className="mt-1 break-words text-xs text-muted-foreground" dir="auto">{e ? e.message : b('The request failed.', 'فشل الطلب.')}</p>
    </div>
  );
}

function LockBanner() {
  const b = useBi();
  return (
    <Notice tone="warn" className="flex items-start gap-2">
      <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span data-testid="connector-lock">
        {b('Live AI is LOCKED. This screen only runs a stand-in provider on this computer: no AI service is called, no key is held, no money is spent. Real providers need the owner\'s Stage 2 approval, which has not been given.',
          'الذكاء الاصطناعي المباشر مقفل. تشغّل هذه الشاشة مزوّدًا بديلًا على هذا الحاسوب فقط: لا تُستدعى أي خدمة ذكاء اصطناعي، ولا يوجد مفتاح، ولا يُنفق مال. المزوّدون الحقيقيون يحتاجون موافقة المالك على المرحلة 2 ولم تُعطَ.')}
      </span>
    </Notice>
  );
}

export default function Connector() {
  const b = useBi();
  const qc = useQueryClient();
  const { state, connected, query: statusQuery } = useBridgeState();
  const status = useQuery({ queryKey: ['bridge', 'connector-status'], queryFn: () => bridge.connectorStatus(), enabled: connected, retry: false, staleTime: 0 });
  const [prompt, setPrompt] = useState('');
  const [shown, setShown] = useState<ConnectorPreview | null>(null);
  const preview = useMutation({ mutationFn: (text: string) => bridge.connectorPreview(text), onSuccess: (a) => setShown(a.data), onError: () => setShown(null) });
  const run = useMutation({
    mutationFn: (v: { text: string; hash: string }) => bridge.connectorRun(v.text, v.hash),
    // The approval is used up by a run (also a failed one), so the screen asks for a new preview.
    onSettled: () => { setShown(null); void qc.invalidateQueries({ queryKey: ['bridge', 'connector-status'] }); },
  });
  const s = status.data?.data;
  const remaining = s && s.spentTodayUsd !== null ? Math.max(0, s.caps.perDayUsd - s.spentTodayUsd) : null;

  return (
    <div className="space-y-6">
      <PageHeader title={b('AI connector (test)', 'موصل الذكاء الاصطناعي (تجريبي)')}
        description={b('Preview the exact text, approve it, and run the stand-in provider. This is a test of the approval and spending controls.', 'عاين النص بالضبط ووافق عليه ثم شغّل المزوّد البديل. هذا اختبار لضوابط الموافقة والإنفاق.')} />
      <LockBanner />
      {!connected ? <BridgeDown state={state} error={statusQuery.error} onRetry={() => statusQuery.refetch()} /> : (
        <>
          <Card data-testid="connector-status">
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2"><ShieldCheck className="h-5 w-5 text-good" />{b('Provider and spending today', 'المزوّد والإنفاق اليوم')} <EngineDataBadge /></CardTitle>
              <CardDescription>{b('The spending total is saved in your local store, so the daily limit still holds after a restart.', 'يُحفظ مجموع الإنفاق في مخزنك المحلي، فيبقى الحد اليومي ساريًا بعد إعادة التشغيل.')}</CardDescription>
            </CardHeader>
            <CardContent>
              {status.isError ? <Problem error={status.error} /> : !s ? <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{b('Reading…', 'جارٍ القراءة…')}</p> : (
                <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
                  <div><dt className="text-muted-foreground">{b('Provider', 'المزوّد')}</dt><dd dir="ltr" data-testid="connector-provider">{s.provider} <Badge variant="muted">{b('simulated', 'محاكى')}</Badge></dd></div>
                  <div><dt className="text-muted-foreground">{b('Model', 'النموذج')}</dt><dd dir="ltr">{s.model}</dd></div>
                  <div><dt className="text-muted-foreground">{b('API key held', 'مفتاح محفوظ')}</dt><dd data-testid="connector-key">{b('No', 'لا')}</dd></div>
                  <div><dt className="text-muted-foreground">{b('Limit per call', 'الحد لكل استدعاء')}</dt><dd dir="ltr">{usd(s.caps.perCallUsd)}</dd></div>
                  <div><dt className="text-muted-foreground">{b('Limit per day', 'الحد اليومي')}</dt><dd dir="ltr" data-testid="connector-day-cap">{usd(s.caps.perDayUsd)}</dd></div>
                  <div><dt className="text-muted-foreground">{b('Counted today', 'المحتسب اليوم')}</dt><dd dir="ltr" data-testid="connector-spent">{usd(s.spentTodayUsd)}</dd></div>
                  <div className="sm:col-span-2 lg:col-span-3"><dt className="text-muted-foreground">{b('Left under the daily limit', 'المتبقي تحت الحد اليومي')}</dt><dd dir="ltr" data-testid="connector-remaining">{usd(remaining)}</dd></div>
                </dl>
              )}
              {s && s.spentTodayUsd === null && <Notice tone="warn" className="mt-3">{b('The local store is closed, so the spending total cannot be read and every call is refused. Restore a backup on the Projects page.', 'المخزن المحلي مغلق فلا يمكن قراءة مجموع الإنفاق وكل استدعاء مرفوض. استعد نسخة احتياطية من صفحة المشاريع.')}</Notice>}
            </CardContent>
          </Card>

          <Card data-testid="connector-form">
            <CardHeader>
              <CardTitle>{b('1. Write and preview', '1. اكتب وعاين')}</CardTitle>
              <CardDescription>{b(`Up to ${MAX_CHARS} characters. Emails and long numbers are masked before anything is shown or sent.`, `حتى ${MAX_CHARS} حرفًا. تُقنَّع البريد الإلكتروني والأرقام الطويلة قبل عرض أي شيء أو إرساله.`)}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <label htmlFor="connector-prompt" className="text-sm font-medium">{b('Text for the stand-in provider', 'نص للمزوّد البديل')}</label>
              <Textarea id="connector-prompt" value={prompt} maxLength={MAX_CHARS} rows={3} onChange={(e) => { setPrompt(e.target.value); setShown(null); }} />
              <Button disabled={preview.isPending || !prompt.trim()} onClick={() => { run.reset(); preview.mutate(prompt); }}>
                {preview.isPending && <Loader2 className="animate-spin" />}{b('Preview', 'معاينة')}
              </Button>
              {preview.isError && <Problem error={preview.error} />}
            </CardContent>
          </Card>

          {shown && (
            <Card data-testid="connector-preview">
              <CardHeader>
                <CardTitle>{b('2. Approve exactly this', '2. وافق على هذا بالضبط')}</CardTitle>
                <CardDescription>{b('This approval works once, only for this text, for 10 minutes.', 'تعمل هذه الموافقة مرة واحدة، لهذا النص فقط، لمدة 10 دقائق.')}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <pre dir="auto" data-testid="connector-shown-text" className="whitespace-pre-wrap break-words rounded-md border bg-muted/40 p-3">{shown.prompt}</pre>
                {shown.promptWasMasked && <Notice tone="warn">{b('Some of your text was masked (an email or a long number).', 'تم تقنيع جزء من نصك (بريد إلكتروني أو رقم طويل).')}</Notice>}
                <p dir="ltr" data-testid="connector-estimate">{shown.model} · {b('largest possible cost', 'أعلى تكلفة ممكنة')}: {usd(shown.maxCostUsd)} · hash {shown.hash.slice(0, 12)}…</p>
                <Button data-testid="connector-approve" disabled={run.isPending} onClick={() => run.mutate({ text: prompt, hash: shown.hash })}>
                  {run.isPending ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}{b('Approve this exact text and run the stand-in', 'أوافق على هذا النص بالضبط وشغّل المزوّد البديل')}
                </Button>
              </CardContent>
            </Card>
          )}

          {run.isError && <Problem error={run.error} />}
          {run.data && (
            <Card data-testid="connector-result">
              <CardHeader><CardTitle>{b('3. Result', '3. النتيجة')} <Badge variant="muted">{b('SIMULATED', 'محاكاة')}</Badge></CardTitle></CardHeader>
              <CardContent className="space-y-2 text-sm">
                <pre dir="auto" className="whitespace-pre-wrap break-words rounded-md border bg-muted/40 p-3">{run.data.data.text}</pre>
                <p dir="ltr" data-testid="connector-result-cost">{b('Counted against today\'s limit', 'المحتسب من الحد اليومي')}: {usd(run.data.data.costUsd)} · {b('real money spent', 'المال الحقيقي المُنفق')}: {usd(run.data.data.realCostUsd)}</p>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
