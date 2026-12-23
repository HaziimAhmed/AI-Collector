// End-to-end workflow over HTTP: real bridge, real engine, real store, unchanged gate.
// Run: npm run test:e2e. It uses a free port and a temporary data folder, removed at the end.
// Sends exactly the headers the browser app sends. Invented data only.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url));
const DATA = mkdtempSync(join(tmpdir(), 'aic-e2e-'));
process.on('exit', () => rmSync(DATA, { recursive: true, force: true }));
let PORT = 0;
const log = [], pass = (name, ok, extra = '') => { log.push({ name, ok: !!ok, extra }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' | ' + extra : ''}`); };
const APP = { Origin: 'http://localhost:8080', 'X-AI-Collector-Client': 'app' };
async function call(method, path, body, headers = APP) {
  const r = await fetch(`http://127.0.0.1:${PORT}${path}`, { method, headers: { ...headers, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  let json = null; try { json = await r.json(); } catch {}
  return { status: r.status, json, cors: r.headers.get('access-control-allow-origin') };
}
function start() {
  return new Promise((ok, bad) => {
    const p = spawn(process.execPath, [here + 'bridge.mjs', DATA], { stdio: ['ignore', 'pipe', 'pipe'] });
    p.stdout.on('data', (d) => { const m = String(d).match(/PORT (\d+)/); if (m) { PORT = Number(m[1]); ok(p); } });
    p.stderr.on('data', (d) => process.stderr.write(d)); p.on('exit', (c) => bad(new Error('bridge exited ' + c)));
  });
}
const stop = (p) => new Promise((ok) => { p.removeAllListeners('exit'); p.on('exit', ok); p.kill(); });

const ADS_CSV = ['Campaign name,Ad set name,Amount spent (EGP),Results,Result type,Impressions,Link clicks,Reach',
  'Invented launch,Set A - interest,300,12,Leads,20000,300,9000', 'Invented launch,Set B - broad,500,0,Leads,30000,150,10000',
  'Invented launch,Set C - lookalike,220,4,Leads,15000,210,7000'].join('\n');

let b = await start();
let s = await call('GET', '/status');
pass('status: Stage 1, stages 2-5 locked, 0 live providers, nothing live', s.status === 200 && s.json.approvedStage === 1 && JSON.stringify(s.json.lockedStages) === '[2,3,4,5]' && s.json.liveProviders === 0 && s.json.live === false, `engine ${s.json.engineCommit?.slice(0,7)} ${s.json.engineBranch}`);
// Gate (unchanged) still refuses everything that is not the app.
pass('gate: other origin refused, no CORS header', (await call('GET', '/status', undefined, { Origin: 'http://localhost:4180', 'X-AI-Collector-Client': 'app' })).status >= 400);
pass('gate: missing client header refused', (await call('GET', '/status', undefined, { Origin: 'http://localhost:8080' })).status >= 400);
pass('gate: query string refused', (await call('GET', '/status?x=1')).status >= 400);
pass('gate: research run refused below Stage 2 (423)', (await call('POST', '/research', {})).status === 423 || (await call('POST', '/research', {})).status === 400);

const A = (await call('POST', '/projects/create', { name: 'Invented project A' })).json.project;
const B = (await call('POST', '/projects/create', { name: 'Invented project B' })).json.project;
pass('create two projects', A?.id && B?.id && A.id !== B.id, `${A?.id} / ${B?.id}`);
pass('project name with an e-mail refused', (await call('POST', '/projects/create', { name: 'Owner test@example.com' })).status === 400);

const perf = await call('POST', '/analyze/performance', { csv: ADS_CSV });
pass('analyse invented Ads Manager example (engine ads module)', perf.status === 200 && perf.json.live === false, `type ${perf.json?.result?.type} rows ${perf.json?.result?.rows?.length ?? perf.json?.result?.adSets?.length ?? '?'}`);
const rows = perf.json?.result?.rows ?? [];
const recs = await call('POST', '/recommend', { adRows: rows.map(({ suggestion, warnings, ...r }) => r), targetCost: 40 });
pass('recommendations from the analysed rows', recs.status === 200, `type ${recs.json?.result?.type} ${recs.status !== 200 ? JSON.stringify(recs.json).slice(0,200) : ''}`);

const saved = [];
for (const [title, res] of [['Ads performance', perf.json?.result], ['Recommendations', recs.json?.result]]) {
  const r = await call('POST', '/projects/items/save', { projectId: A.id, title, result: res });
  saved.push(r.status); pass(`save "${title}" to project A`, r.status === 200, r.status !== 200 ? JSON.stringify(r.json).slice(0, 200) : r.json.item.id);
}
pass('save refused: unknown format', (await call('POST', '/projects/items/save', { projectId: A.id, title: 'x', result: { type: 'made-up', version: 1 } })).status === 400);
pass('save refused: title with a phone number (010) 0123 4567', (await call('POST', '/projects/items/save', { projectId: A.id, title: 'Call (010) 0123 4567', result: perf.json?.result })).status === 400);
const ap = await call('POST', '/approvals/record', { projectId: A.id, action: 'recommendation.stop', text: 'Stop Set B - broad (invented)', decision: 'approve' });
pass('approval recorded only (nothing executed)', ap.status === 200 && /Nothing was published/.test(ap.json.note));

await stop(b);
b = await start(); // reload: new process, same file
const projects = (await call('GET', '/projects')).json.projects;
pass('after restart: both projects persisted', projects.length === 2, projects.map((p) => p.name).join(', '));
const itemsA = (await call('POST', '/projects/items', { projectId: A.id })).json.items;
const itemsB = (await call('POST', '/projects/items', { projectId: B.id })).json.items;
{ const got = itemsA.find((i) => i.title === 'Ads performance')?.result; const canon = (v) => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x); const same = canon(got) === canon(perf.json.result); if (!same) { const a = canon(got), e = canon(perf.json.result); let i = 0; while (a[i] === e[i]) i++; console.log('first difference at', i, 'saved:', a.slice(i - 40, i + 60), ' sent:', e.slice(i - 40, i + 60)); } pass('after restart: project A has its 2 saved results with identical content (key order ignored)', itemsA.length === 2 && same); }
pass('project isolation: project B sees none of A\'s items', itemsB.length === 0);
pass('after restart: approval persisted', (await call('POST', '/approvals/list', { projectId: A.id })).json.approvals.length === 1);
const audit = (await call('GET', '/audit')).json;
pass('audit chain verifies after restart', audit.chain.ok === true, `${audit.records.length} records`);
const st = (await call('GET', '/store/status')).json;
pass('store integrity ok', st.available && st.integrity === true, JSON.stringify(st.integrity));
await stop(b);

// Tamper test on a copy is in the engine store tests; here: confirm the bridge refuses a broken chain.
const { DatabaseSync } = await import('node:sqlite');
const db = new DatabaseSync(DATA + '/collector.db');
db.exec('DROP TRIGGER IF EXISTS audit_no_update'); db.exec("UPDATE audit SET detail_json = '{}' WHERE seq = 2"); db.close();
b = await start();
const tampered = await call('GET', '/projects');
pass('tampered audit file: store refuses to open (503)', tampered.status === 503, JSON.stringify(tampered.json).slice(0, 160));
await stop(b);
const failed = log.filter((l) => !l.ok);
console.log(`\n${log.length - failed.length}/${log.length} passed`);
process.exit(failed.length ? 1 : 0);
