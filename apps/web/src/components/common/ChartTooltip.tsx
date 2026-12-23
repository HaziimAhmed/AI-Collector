import type { TooltipProps } from 'recharts';

type Formatter = (value: number, name: string) => string;

/** A themed tooltip for Recharts: text in text inks, a colored key beside it. */
export function ChartTooltip({ active, payload, label, format, labelFormat }: TooltipProps<number, string> & { format?: Formatter; labelFormat?: (l: string) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      {label !== undefined && <p className="mb-1 font-medium">{labelFormat ? labelFormat(String(label)) : String(label)}</p>}
      <ul className="space-y-0.5">
        {payload.map((p) => (
          <li key={String(p.dataKey ?? p.name)} className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-sm" style={{ background: p.color }} aria-hidden="true" />
            <span className="text-muted-foreground">{p.name}</span>
            <span className="ms-auto font-semibold tabular-nums">{format ? format(Number(p.value), String(p.name)) : String(p.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
