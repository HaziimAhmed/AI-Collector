// Local data analysis: the file is read in the browser and never leaves the device.

export function parseCsv(text: string, maxRows = 20000): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
      if (rows.length >= maxRows) return rows;
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

export interface ColumnSummary { name: string; type: 'number' | 'text'; count: number; blanks: number; min?: number; max?: number; mean?: number; top?: { value: string; count: number }[] }

export function summarise(rows: string[][]): { columns: ColumnSummary[]; rows: number } {
  if (!rows.length) return { columns: [], rows: 0 };
  const [header, ...data] = rows;
  const columns = header.map((name, c) => {
    const values = data.map((r) => (r[c] ?? '').trim());
    const filled = values.filter((v) => v !== '');
    const nums = filled.map((v) => Number(v.replace(/,/g, ''))).filter((n) => Number.isFinite(n));
    const isNumber = filled.length > 0 && nums.length === filled.length;
    if (isNumber) {
      return { name: name.trim() || `column ${c + 1}`, type: 'number' as const, count: filled.length, blanks: values.length - filled.length,
        min: Math.min(...nums), max: Math.max(...nums), mean: nums.reduce((a, b) => a + b, 0) / nums.length };
    }
    const counts = new Map<string, number>();
    filled.forEach((v) => counts.set(v, (counts.get(v) ?? 0) + 1));
    return { name: name.trim() || `column ${c + 1}`, type: 'text' as const, count: filled.length, blanks: values.length - filled.length,
      top: [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([value, count]) => ({ value, count })) };
  });
  return { columns, rows: data.length };
}
