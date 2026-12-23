// Reads an Ads Manager report saved as CSV. Nothing here uses the network.

// The columns we understand, with the header names Ads Manager may use.
// Any other column in the file is ignored and never shown.
const COLUMNS = {
  campaign: ['campaign name'],
  adset: ['ad set name'],
  ad: ['ad name'],
  delivery: ['ad delivery', 'delivery status', 'delivery'],
  type: ['result type', 'result indicator'],
  results: ['results'],
  spend: ['amount spent'],
  impressions: ['impressions'],
  reach: ['reach'],
  clicks: ['link clicks'],
  whatsapp: ['messaging conversations started'],
  leads: ['on-facebook leads', 'meta leads', 'leads (form)'],
  start: ['reporting starts'],
  end: ['reporting ends'],
};
const REQUIRED = ['campaign', 'results', 'spend', 'impressions'];
const NUMBERS = ['results', 'spend', 'impressions', 'reach', 'clicks', 'whatsapp', 'leads'];

// Splits CSV text into rows of cells. Handles commas and quotes inside quotes.
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const source = text.replace(/^﻿/, ''); // remove the hidden start mark

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (source[i + 1] === '"') { cell += '"'; i += 1; }
      else quoted = false;
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (char !== '\r') {
      cell += char;
    }
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows.filter((cells) => cells.some((value) => value.trim()));
}

// "1,234.50" -> 1234.5. An empty or unreadable cell is null, not zero.
function toNumber(value) {
  const clean = value.replaceAll(',', '').trim();
  const number = Number(clean);
  return clean && Number.isFinite(number) ? number : null;
}

// Which kind of result a row counts.
export function resultKind(type) {
  if (/messaging|whatsapp/i.test(type)) return 'whatsapp';
  if (/lead/i.test(type)) return 'lead';
  return type ? 'other' : '';
}

// Returns { rows, currency, skipped } or { error, missing }.
export function readReport(text) {
  const [header, ...lines] = parseCsv(text);
  if (!header || !lines.length) return { error: 'empty' };

  const names = header.map((name) => name.trim().toLowerCase());
  const position = {};
  for (const [key, options] of Object.entries(COLUMNS)) {
    // "Amount spent (EGP)" matches "amount spent".
    const index = names.findIndex((name) => options.includes(name.replace(/\s*\([a-z]{3}\)$/, '')));
    if (index >= 0) position[key] = index;
  }

  const missing = REQUIRED.filter((key) => !(key in position));
  if (missing.length) return { error: 'missing', missing };

  const currency = header[position.spend].match(/\(([A-Za-z]{3})\)/)?.[1].toUpperCase() ?? '';

  const all = lines.map((cells) => {
    const row = {};
    for (const key of Object.keys(COLUMNS)) {
      const value = (cells[position[key]] ?? '').trim();
      row[key] = NUMBERS.includes(key) ? toNumber(value) : value;
    }
    row.kind = resultKind(row.type);
    // WhatsApp and lead forms are counted separately. Use their own column,
    // or "Results" when the row's result is of that kind.
    if (row.whatsapp === null && row.kind === 'whatsapp') row.whatsapp = row.results;
    if (row.leads === null && row.kind === 'lead') row.leads = row.results;
    return row;
  });

  // Summary lines have no campaign name.
  const rows = all.filter((row) => row.campaign);
  return { rows, currency, skipped: all.length - rows.length };
}
