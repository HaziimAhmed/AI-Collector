import { useState } from 'react';
import { ArrowRight, Bot, Cpu, GitBranch, Loader2, Lock, Play } from 'lucide-react';
import type { Agent, TaskName } from '@/api/types';
import { OTHER_ROLES, ROLES, TASKS } from '@/api/registry';
import { useAgents, useSimulateTask } from '@/hooks/useApi';
import { useI18n } from '@/lib/i18n';
import { SectionTitle } from '@/components/common/PageHeader';
import { ErrorState, QueryView } from '@/components/common/States';
import { PermissionPills } from '@/components/common/Permissions';
import { DecisionBadge } from '@/components/common/Decision';
import { SimulatedBadge } from '@/components/common/Simulated';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

function AgentCard({ agent }: { agent: Agent }) {
  const { t, tx, formatDate } = useI18n();
  const r = agent.role;
  return (
    <Card className="flex flex-col" data-testid="agent-card">
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-accent p-2 text-accent-foreground">{r.runner ? <Bot className="h-5 w-5" /> : <Cpu className="h-5 w-5" />}</div>
            <div>
              <CardTitle>{tx('agentNames', agent.id)}</CardTitle>
              <p className="text-xs text-muted-foreground" dir="ltr">role: {agent.roleId}{agent.mapping === 'also' ? ` (also: ${agent.underlyingAgent})` : ''}</p>
            </div>
          </div>
          <Badge variant="muted" className="shrink-0">
            <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground" aria-hidden="true" />
            {tx('agents.states', agent.state)}
          </Badge>
        </div>
        <CardDescription className="pt-1">{tx('agentJobs', agent.roleId)}</CardDescription>
      </CardHeader>
      <CardContent className="mt-auto space-y-3 text-xs">
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
          <div><dt className="text-muted-foreground">{t('agents.source')}</dt><dd>{tx('agents.sources', r.source)}</dd></div>
          <div><dt className="text-muted-foreground">{t('agents.agent')}</dt><dd dir="ltr" className="truncate">{agent.underlyingAgent ?? t('agents.code')}</dd></div>
          <div><dt className="text-muted-foreground">{t('agents.output')}</dt><dd dir="ltr" className="truncate">{r.outputType ?? '-'}</dd></div>
          <div><dt className="text-muted-foreground">{t('agents.needs')}</dt><dd dir="ltr">{r.needs.join(', ') || '-'}</dd></div>
          <div className="col-span-2"><dt className="text-muted-foreground">{t('agents.sees')}</dt><dd>{r.reads.length ? r.reads.map((x) => tx('agents.reads', x)).join(', ') : t('agents.seesResults')}</dd></div>
          {agent.skills.length > 0 && <div className="col-span-2"><dt className="text-muted-foreground">{t('nav.skills')}</dt><dd className="mt-1 flex flex-wrap gap-1">{agent.skills.map((s) => <Badge key={s} variant="outline" dir="ltr">{s}</Badge>)}</dd></div>}
        </dl>
        <div>
          <p className="mb-1.5 text-muted-foreground">{t('agents.permissions')}</p>
          <PermissionPills permissions={r.permissions} />
        </div>
        <div className="flex items-center justify-between border-t pt-3">
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="flex items-center gap-2">
                <Switch checked={false} disabled aria-label={t('agents.liveSwitch')} />
                <span className="text-muted-foreground">{t('agents.live')}: {t('common.off')}</span>
              </span>
            </TooltipTrigger>
            <TooltipContent>{t('agents.liveLocked')}</TooltipContent>
          </Tooltip>
          <span className="text-muted-foreground">{agent.lastSimulatedRun ? t('agents.lastRun', { d: formatDate(agent.lastSimulatedRun) }) : t('agents.neverRuns')}</span>
        </div>
      </CardContent>
    </Card>
  );
}

function OrchestratorPanel() {
  const { t, tx } = useI18n();
  const [task, setTask] = useState<TaskName>('audience-plan');
  const sim = useSimulateTask();
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2"><CardTitle className="flex items-center gap-2"><GitBranch className="h-4 w-4 text-primary" />{t('agents.orchestrator')}</CardTitle><SimulatedBadge kind={sim.data?.kind} /></div>
        <CardDescription>{t('agents.orchestratorBody')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {(Object.keys(TASKS) as TaskName[]).map((k) => (
            <Button key={k} size="sm" variant={task === k ? 'default' : 'outline'} onClick={() => { setTask(k); sim.reset(); }}>{tx('tasks', k)}</Button>
          ))}
          <Button size="sm" variant="secondary" onClick={() => sim.mutate(task)} disabled={sim.isPending}>
            {sim.isPending ? <Loader2 className="animate-spin" /> : <Play className="rtl:rotate-180" />}{t('agents.simulate')}
          </Button>
        </div>
        <ol className="flex flex-wrap items-center gap-1.5 text-xs">
          {(sim.data?.data.order ?? TASKS[task]).map((id, i, arr) => (
            <li key={id} className="flex items-center gap-1.5">
              <span className="rounded-md border bg-muted/50 px-2 py-1" dir="ltr">
                {id}
                {sim.data && <span className="ms-1 text-good">✓ {sim.data.data.calls[id] && sim.data.data.calls[id]! > 1 ? `×${sim.data.data.calls[id]}` : ''}</span>}
              </span>
              {i < arr.length - 1 && <ArrowRight className="h-3 w-3 text-muted-foreground rtl:rotate-180" aria-hidden="true" />}
            </li>
          ))}
          <li className="flex items-center gap-1.5"><ArrowRight className="h-3 w-3 text-muted-foreground rtl:rotate-180" aria-hidden="true" /><span className="rounded-md border border-primary/40 bg-accent px-2 py-1" dir="ltr">security-privacy</span></li>
        </ol>
        {sim.isError && <ErrorState error={sim.error} />}
        {sim.data && (
          <div className="space-y-2 rounded-lg border p-4 text-sm" aria-live="polite">
            <div className="flex flex-wrap items-center gap-2">
              <DecisionBadge decision={sim.data.data.decision} />
              <Badge variant="outline">live: {String(sim.data.data.live)}</Badge>
              <Badge variant="outline">published: {String(sim.data.data.published)}</Badge>
              <Badge variant={sim.data.data.privacy.verdict === 'pass' ? 'good' : 'bad'}>{t('agents.privacy')}: {sim.data.data.privacy.verdict}</Badge>
            </div>
            <ul className="list-disc space-y-0.5 ps-5 text-xs text-muted-foreground" dir="ltr">{sim.data.data.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function EngineTeam() {
  const { t, tx } = useI18n();
  const query = useAgents();
  return (
    <>
      <div className="mb-6 flex items-start gap-3 rounded-lg border bg-muted/40 p-4 text-sm">
        <Lock className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
        <p className="text-muted-foreground">{t('agents.lockedNote')}</p>
      </div>
      <OrchestratorPanel />
      <SectionTitle>{t('agents.team')}</SectionTitle>
      <QueryView query={query} isEmpty={(d) => d.length === 0}>
        {(agents) => (
          <>
            <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">{agents.map((a) => <AgentCard key={a.id} agent={a} />)}</div>
            <SectionTitle>{t('agents.otherRoles')}</SectionTitle>
            <Card>
              <ul className="divide-y text-sm">
                {OTHER_ROLES.map((id) => (
                  <li key={id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                    <Badge variant="outline" dir="ltr">{id}</Badge>
                    <span className="min-w-0 flex-1 text-muted-foreground">{tx('agentJobs', id)}</span>
                    <PermissionPills permissions={ROLES[id].permissions} />
                  </li>
                ))}
              </ul>
            </Card>
          </>
        )}
      </QueryView>
    </>
  );
}
