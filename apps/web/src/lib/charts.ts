import { useI18n } from '@/lib/i18n';

/** Axis settings that follow the reading direction (time runs right-to-left in Arabic). */
export function useChartAxes() {
  const { dir } = useI18n();
  const rtl = dir === 'rtl';
  return {
    rtl,
    x: { reversed: rtl, tickLine: false, axisLine: false, tickMargin: 8, minTickGap: 24 } as const,
    y: { orientation: rtl ? ('right' as const) : ('left' as const), tickLine: false, axisLine: false, width: 48 } as const,
    grid: { strokeDasharray: '3 3', vertical: false } as const,
  };
}
