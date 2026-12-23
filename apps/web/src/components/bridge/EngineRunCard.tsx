// Runs the engine's own orchestrator (orchestrator.run) through the bridge, on
// the fixed invented brief only (owner decision Q6), with the offline runner:
// roles that need an AI model are placeholders. Nothing is live or published.
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Loader2, PlayCircle } from 'lucide-react';
import { bridge } from '@/api/bridge/bridgeClient';
import { ErrorNotice } from '@/components/common/States';
import type { OrchestrationRun, TaskName } from '@/api/types';
import { useBi } from '@/core/react';
import { Notice } from '@/components/common/Kit';
import { BridgeDownLine, EngineDataBadge, useBridgeState } from './BridgeParts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export const ENGINE_TASKS: TaskName[] = ['audience-plan', 'lead-review', 'performance-report'];
type Run = OrchestrationRun & { inputs: string; outputTypes: Record<string, string | null> };

const tone = (d: string) => (d === 'blocked' ? 'bad' : d === 'owner-review' ? 'warn' : 'good') as 'bad' | 'warn' | 'good';

export function EngineRunCard() {
  const b = useBi();
  const { state, connected } = useBridgeState();
  const [task, setTask] = useState<TaskName | null>(null);
  const run = useMutation({ mutationFn: async (t: TaskName) => (await bridge.analyze('/orchestrator/simulate', { task: t })).data.result as Run });
  const r = run.data;
  return (
    <Card data-testid="engine-run">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2"><PlayCircle className="h-5 w-5" />{b('Run a task in the engine orchestrator', 'شغّل مهمة في منسق المحرك')} <EngineDataBadge /></CardTitle>
        <CardDescription>{b('The engine\'s own orchestrator runs every role on a fixed invented brief. Roles that need an AI model are placeholders until Stage 2. Your own data is analysed on the Engine analysis page.', 'يشغّل منسق المحرك كل الأدوار على موجز مُختلق ثابت. الأدوار التي تحتاج نموذج ذكاء اصطناعي بدائل حتى المرحلة 2. تُحلَّل بياناتك في صفحة تحليل المحرك.')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!connected ? <BridgeDownLine state={state} /> : (
          <>
            <div className="flex flex-wrap gap-2">
              {ENGINE_TASKS.map((t) => (
                <Button key={t} variant={task === t ? 'default' : 'outline'} size="sm" disabled={run.isPending} onClick={() => { setTask(t); run.mutate(t); }}>
                  {run.isPending && task === t && <Loader2 className="animate-spin" />}<span dir="ltr">{t}</span>
                </Button>
              ))}
            </div>
            {run.isError && <ErrorNotice error={run.error} fallback={b('The engine run failed.', 'فشل تشغيل المحرك.')} />}
            {r && (
              <div className="space-y-2 text-sm" data-testid="engine-run-result" data-decision={r.decision}>
                <p className="flex flex-wrap items-center gap-2">{b('Engine decision', 'قرار المحرك')}: <Badge variant={tone(r.decision)} dir="ltr">{r.decision}</Badge>
                  <Badge variant="outline">{b('privacy', 'الخصوصية')}: {r.privacy.verdict}</Badge><Badge variant="muted">live: false · published: false</Badge></p>
                <ul className="list-disc ps-5 text-xs" dir="ltr">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
                <div className="flex flex-wrap gap-1.5" dir="ltr">{r.order.map((role) => <Badge key={role} variant={r.status[role] === 'ok' ? 'good' : r.status[role] === 'failed' || r.status[role] === 'blocked' ? 'bad' : 'muted'}>{role}: {r.status[role] ?? '—'}</Badge>)}</div>
                <Notice>{b('Inputs', 'المدخلات')}: <span dir="ltr">{r.inputs}</span>. {b('The owner still decides; nothing was published, changed or spent.', 'المالك هو من يقرر؛ لم يُنشر أو يُغيَّر أو يُنفق شيء.')}</Notice>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
