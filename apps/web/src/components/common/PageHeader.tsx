import type { ReactNode } from 'react';
import { SimulatedBadge } from './Simulated';

export function PageHeader({ title, description, actions, simulated = true }: { title: string; description?: string; actions?: ReactNode; simulated?: boolean }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
          <SimulatedBadge show={simulated} />
        </div>
        {description && <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function SectionTitle({ children, extra }: { children: ReactNode; extra?: ReactNode }) {
  return (
    <div className="mb-3 mt-8 flex items-center justify-between gap-2 first:mt-0">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{children}</h2>
      {extra}
    </div>
  );
}
