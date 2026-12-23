// Small shared pieces for the newer screens.
import type { ReactNode } from 'react';
import { ExternalLink, Info, ShieldAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useBi, useCore } from '@/core/react';

export function Notice({ tone = 'info', children, className }: { tone?: 'info' | 'warn' | 'bad'; children: ReactNode; className?: string }) {
  const Icon = tone === 'info' ? Info : ShieldAlert;
  return (
    <div role={tone === 'bad' ? 'alert' : 'note'} className={cn('flex gap-2 rounded-lg border p-3 text-sm',
      tone === 'info' && 'border-primary/30 bg-primary/5', tone === 'warn' && 'border-warn/40 bg-warn/10', tone === 'bad' && 'border-bad/40 bg-bad/10', className)}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 space-y-1">{children}</div>
    </div>
  );
}

/** An official link that was opened on `checkedOn`. Opens in a new tab without sharing the referrer. */
export function OfficialLink({ href, children, checkedOn }: { href: string; children?: ReactNode; checkedOn?: string }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline" dir="ltr">
        {children ?? href.replace(/^https:\/\//, '')}<ExternalLink className="h-3 w-3" aria-hidden="true" />
      </a>
      {checkedOn && <span className="text-[11px] text-muted-foreground" dir="ltr">({checkedOn})</span>}
    </span>
  );
}

const STATUS_TONE: Record<string, 'good' | 'warn' | 'bad' | 'muted' | 'secondary'> = {
  Available: 'secondary', 'Implemented (mock)': 'warn', Designed: 'secondary', Planned: 'muted', 'Awaiting credentials': 'warn', 'Disabled/failed': 'bad',
  Discovered: 'muted', 'Under Review': 'warn', Approved: 'good', Installed: 'secondary', Tested: 'good', Rejected: 'bad',
};
export function StatusBadge({ status }: { status: string }) {
  return <Badge variant={STATUS_TONE[status] ?? 'secondary'} data-status={status} dir="ltr">{status}</Badge>;
}

export function Field({ label, children, hint, htmlFor }: { label: string; children: ReactNode; hint?: string; htmlFor?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium">{label}</label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function Select({ value, onChange, options, id, label }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; id?: string; label?: string }) {
  return (
    <select id={id} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}
      className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function LocalOnlyBadge({ text }: { text: string }) {
  return <Badge variant="secondary" data-testid="local-only">{text}</Badge>;
}

/** Shows its children only when an internal skill is enabled; otherwise explains and (for the owner) offers to enable it. */
export function SkillGate({ skillId, name, children }: { skillId: string; name: string; children: ReactNode }) {
  const core = useCore();
  const b = useBi();
  if (core.enabledSkills()[skillId]) return <>{children}</>;
  const canEnable = core.check('skill.toggle').allowed;
  return (
    <Notice tone="warn">
      <p>{b(`The "${name}" skill is built and tested but disabled until the owner approves it.`, `مهارة "${name}" مبنية ومختبرة لكنها معطّلة حتى يوافق المالك عليها.`)}</p>
      {canEnable
        ? <Button size="sm" onClick={() => core.setSkillEnabled(skillId, true)} data-testid={`enable-${skillId}`}>{b('Approve and enable', 'وافق وفعّل')}</Button>
        : <p className="text-xs">{b('Ask the owner profile to enable it.', 'اطلب من ملف المالك تفعيلها.')}</p>}
    </Notice>
  );
}
