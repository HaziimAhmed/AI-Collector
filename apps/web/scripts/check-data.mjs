// Pre-flight check for a REAL Ads Manager export or lead outcomes file.
//
//   node scripts/check-data.mjs ads   path/to/ads-export.csv [--target 40]
//   node scripts/check-data.mjs leads path/to/leads.csv
//
// It answers one question before you load a file into the app: "will this file
// load, and is it clean?". It runs the SAME engine code the app uses (through the
// bridge's own functions), offline, and it never prints a cell from your file.
// You only see counts, column names that look like normal field names, and the
// engine's own refusal reasons (which are written without values).
//
// Exit code 0 = ready to load, 1 = fix the file first, 2 = could not run.

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createAnalyzeRoutes, RouteError } from '../bridge/analyze.mjs';
import { loadAnalyzers, readEngineFacts } from '../bridge/engine-access.mjs';

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu;
const PHONE_LIKE = /\+?\p{Nd}(?:[\s().-]{0,2}\p{Nd}){9,}/gu; // wider than the engine guard: also catches "(010) 0123 4567"
const URL_LIKE = /\bhttps?:\/\/|\bwww\./giu;
const DECIMAL_COMMA = /^\d{1,3}(?:\.\d{3})*,\d{1,2}$/;
const NORMAL_NAME = /^[A-Za-z][A-Za-z0-9 _()%-]{0,40}$/;

const [kind, file, ...rest] = process.argv.slice(2);
// A flag given without a value ("--target" at the end) counts as an empty value, so it is refused below.
const flag = (name) => { const i = rest.indexOf(name); return i >= 0 ? (rest[i + 1] ?? '') : undefined; };
const problems = [];
const warnings = [];
const say = (line = '') => console.log(line);

if (!['ads', 'leads'].includes(kind) || !file) {
  console.error('Usage: node scripts/check-data.mjs ads|leads <file.csv> [--target <number>]');
  process.exit(2);
}
const path = resolve(file);
if (!existsSync(path)) { console.error('File not found. Check the path (nothing was read).'); process.exit(2); }

let text = readFileSync(path, 'utf8');
if (text.includes('�')) warnings.push('The file has characters that are not valid UTF-8. Save it again as "CSV UTF-8".');
const bom = text.charCodeAt(0) === 0xfeff;
if (bom) text = text.slice(1);

// ---------- file-level scans (counts only) ----------
const lines = text.split(/\r?\n/);
const count = (re) => (text.match(re) ?? []).length;
const emails = count(EMAIL);
const phones = count(PHONE_LIKE);
const urls = count(URL_LIKE);
say(`File: ${lines.filter((l) => l.trim()).length} non-empty lines, ${Math.round(Buffer.byteLength(text) / 1024)} KB${bom ? ', UTF-8 with BOM (fine)' : ''}`);
if (emails) problems.push(`${emails} e-mail address(es) found in the file. Remove them; the app refuses personal data.`);
if (phones) problems.push(`${phones} phone-like number(s) found in the file. Remove them; the app refuses personal data.`);
if (urls) warnings.push(`${urls} web address(es) found. Make sure none is a personal profile link.`);
if (text.split(/\r?\n/).some((l) => (l.match(/;/g) ?? []).length >= 3 && (l.match(/,/g) ?? []).length === 0)) {
  problems.push('The file looks semicolon-separated. Export or save it as comma-separated CSV (UTF-8).');
}

// ---------- engine analysis ----------
let analyzers;
let routes;
try {
  analyzers = await loadAnalyzers();
  routes = createAnalyzeRoutes(analyzers, await readEngineFacts());
} catch (error) {
  console.error(`Could not load the engine (${error?.name ?? 'error'}). Is the engine folder next to this app? Nothing was checked.`);
  process.exit(2);
}

const header = (analyzers.adsReport.parseCsv(text)[0] ?? []).map((h) => String(h).trim());
const unusual = header.filter((h) => h && !NORMAL_NAME.test(h)).length;
if (unusual) warnings.push(`${unusual} column name(s) look unusual (long or with symbols). If a header contains a person's details, remove it.`);

const run = (route, body) => {
  try { return { ok: true, value: routes[route](body).result }; } catch (error) {
    if (error instanceof RouteError) return { ok: false, message: error.message, details: error.details ?? [] };
    return { ok: false, message: 'The engine could not read the file.', details: [] };
  }
};

if (kind === 'ads') {
  const target = flag('--target');
  if (target !== undefined && !(Number(target) > 0)) { console.error('--target must be a number above zero.'); process.exit(2); }
  const r = run('/analyze/performance', { csv: text, ...(target !== undefined ? { targetCost: Number(target) } : {}) });
  if (!r.ok) {
    problems.push(`The engine cannot read this export: ${r.message}`);
    for (const d of r.details.slice(0, 10)) problems.push(`  ${d}`);
  } else {
    const v = r.value;
    const rows = v.rows ?? [];
    const skipped = analyzers.adsReport.readReport(text).skipped ?? 0;
    say(`Rows read: ${rows.length}${skipped ? ` (skipped ${skipped} summary or empty line(s))` : ''}. Currency: ${v.currency || 'not in the header'}.`);
    const kinds = {};
    for (const row of rows) kinds[row.kind || 'other'] = (kinds[row.kind || 'other'] ?? 0) + 1;
    say(`Result types: ${Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}`);
    say(`Campaigns ${new Set(rows.map((x) => x.campaign)).size}, ad sets ${new Set(rows.map((x) => x.adset).filter(Boolean)).size}, ads ${new Set(rows.map((x) => x.ad).filter(Boolean)).size}.`);
    if (!rows.some((x) => x.adset)) warnings.push('No ad set column: lead quality cannot be matched to ad sets. Add "Ad set name" to the export.');
    const noSpend = rows.filter((x) => x.spend === null).length;
    const noResults = rows.filter((x) => x.results === null).length;
    if (noSpend) problems.push(`${noSpend} row(s) have a spend value that could not be read as a number.`);
    if (noResults) warnings.push(`${noResults} row(s) have no Results value (treated as no results).`);
    if (!v.currency) warnings.push('The spend column has no currency in its name (for example "Amount spent (EGP)").');
    const decimalCommas = analyzers.adsReport.parseCsv(text).slice(1).flat().filter((c) => DECIMAL_COMMA.test(String(c).trim())).length;
    if (decimalCommas) problems.push(`${decimalCommas} number(s) use a decimal comma (like 1.234,50). Export with a dot as the decimal mark, otherwise amounts are read wrongly.`);
    const t = v.totals ?? {};
    say(`Totals: spend ${t.spend ?? '?'}, impressions ${t.impressions ?? '?'}, clicks ${t.clicks ?? '?'}, leads ${t.leads ?? 0}, WhatsApp conversations ${t.whatsapp ?? 0}.`);
    if (target === undefined) warnings.push('No --target given: the engine will not say Keep, Fix, Stop or Wait. Pass your target cost per result to see suggestions.');
    else {
      const actions = {};
      for (const row of rows) { const a = row.suggestion?.action; if (a) actions[a] = (actions[a] ?? 0) + 1; }
      say(`Suggestions at a target of ${target}: ${Object.entries(actions).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}`);
    }
  }
} else {
  const r = run('/analyze/leads', { csv: text });
  if (!r.ok) {
    problems.push(`The engine cannot read this lead file: ${r.message}`);
    for (const d of r.details.slice(0, 15)) problems.push(`  ${d}`);
  } else {
    const o = r.value.overall ?? {};
    say(`Leads read: ${o.total ?? '?'}. With a decision: ${o.decided ?? '?'}. Qualified: ${o.qualified ?? '?'}${typeof o.qualifiedRate === 'number' ? ` (${Math.round(o.qualifiedRate * 100)}%)` : ''}. Still pending: ${o.pending ?? 0}. No answer: ${o.noAnswer ?? 0}.`);
    for (const a of r.value.adSets ?? []) say(`  ad set ${String(a.adSet).slice(0, 40)}: ${a.decided} decided, ${a.qualified} qualified, ${a.verdict ?? 'no verdict'}`);
    if (!(o.decided >= (r.value.minSample ?? 30))) warnings.push('Fewer than the minimum sample of decided leads overall: the engine will give no judgement.');
    for (const w of (r.value.warnings ?? []).slice(0, 5)) warnings.push(String(w).slice(0, 200));
  }
}

say();
for (const w of warnings) say(`  note: ${w}`);
for (const p of problems) say(`  FIX:  ${p}`);
say('Reminder: the engine cannot recognise a person\'s name. Remove names from campaign, ad set and ad names yourself.');
say();
say(problems.length ? 'NOT READY: fix the items marked FIX, then run this check again.' : 'READY: this file should load in the app.');
process.exit(problems.length ? 1 : 0);
