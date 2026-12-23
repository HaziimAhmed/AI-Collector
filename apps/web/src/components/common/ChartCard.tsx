import { useState, type ReactNode } from 'react';
import { BarChart3, Table2 } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { SimulatedBadge } from './Simulated';
import type { ResultKind } from '@/api/types';

/**
 * A chart with a title that says what it shows, a "Simulated" mark drawn on the
 * chart itself, and a table view of the same numbers (accessibility).
 */
export function ChartCard({ title, description, chart, table, caveat, simulated = true, kind, actions }: {
  title: string; description?: string; chart: ReactNode; table: ReactNode; caveat?: string; simulated?: boolean; kind?: ResultKind; actions?: ReactNode;
}) {
  const { t } = useI18n();
  const [asTable, setAsTable] = useState(false);
  return (
    <Card className="flex flex-col">
      <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>{title}</CardTitle>
            <SimulatedBadge show={simulated} kind={kind} />
          </div>
          {description && <CardDescription className="mt-1">{description}</CardDescription>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {actions}
          <Button variant="ghost" size="icon" onClick={() => setAsTable((v) => !v)} aria-pressed={asTable} aria-label={asTable ? t('charts.showChart') : t('charts.showTable')} title={asTable ? t('charts.showChart') : t('charts.showTable')}>
            {asTable ? <BarChart3 /> : <Table2 />}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex-1">
        {asTable ? <div className="max-h-80 overflow-auto">{table}</div> : <div dir="ltr" className="h-64 w-full">{chart}</div>}
        {caveat && <p className="mt-3 text-xs text-muted-foreground">{caveat}</p>}
      </CardContent>
    </Card>
  );
}
