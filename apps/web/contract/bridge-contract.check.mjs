// Bridge contract tests (docs/BRIDGE-CONTRACT.md). Plain node:test, no packages.
// Starts the bridge of the app clone in BRIDGE_APP (default: this app) on a free port
// with a temporary data folder. Invented data only. Nothing leaves this computer.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const APP = resolve(process.env.BRIDGE_APP ?? fileURLToPath(new URL('..', import.meta.url)));
const ENGINE = resolve(APP, '../..');
const STRICT = process.env.CONTRACT_STRICT === '1';
const mod = (rel) => import(pathToFileURL(join(APP, rel)).href);
const ORIGIN = 'http://localhost:8080';
const gateMod = await mod('bridge/gate.mjs');
const ROUTES = gateMod.ROUTES;
let child, port, dataDir, fixtures;

before(async () => {
  fixtures = await import(pathToFileURL(join(ENGINE, 'tests/fixtures/intel-synthetic.mjs')).href);
  dataDir = mkdtempSync(join(tmpdir(), 'bridge-contract-'));
  child = spawn(process.execPath, [fileURLToPath(new URL('./start-bridge.mjs', import.meta.url)), APP, dataDir], { stdio: ['ignore', 'pipe', 'inherit'] });
  port = await new Promise((ok, bad) => {
    child.stdout.on('data', (d) => { const m = /PORT (\d+)/.exec(String(d)); if (m) ok(Number(m[1])); });
    child.on('exit', (c) => bad(new Error('bridge exited ' + c)));
  });
});
after(async () => { child.removeAllListeners('exit'); await new Promise((ok) => { child.on('exit', ok); child.kill(); }); rmSync(dataDir, { recursive: true, force: true }); });

/** Raw request so every header (or its absence) is under test control. */
function raw(method, path, { headers = {}, body } = {}) {
  return new Promise((ok, bad) => {
    const h = { Host: `127.0.0.1:${port}`, Origin: ORIGIN, 'X-AI-Collector-Client': 'app', ...headers };
    for (const k of Object.keys(h)) if (h[k] === null) delete h[k];
    const data = body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body);
    if (data !== null && !('Content-Type' in headers)) h['Content-Type'] = 'application/json';
    if (data !== null && !('Content-Length' in headers)) h['Content-Length'] = Buffer.byteLength(data);
    for (const k of Object.keys(h)) if (h[k] === null) delete h[k];
    const r = http.request({ host: '127.0.0.1', port, method, path, headers: h, setHost: false }, (res) => {
      let t = ''; res.setEncoding('utf8'); res.on('data', (c) => { t += c; });
      res.on('end', () => { let json = null; try { json = t ? JSON.parse(t) : null; } catch {} ok({ status: res.statusCode, headers: res.headers, json, text: t }); });
    });
    r.on('error', bad); if (data !== null) r.write(data); r.end();
  });
}
const get = (p, o) => raw('GET', p, o);
const post = (p, body, o = {}) => raw('POST', p, { ...o, body });
const SECURITY = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cross-origin-resource-policy': 'same-site', 'x-frame-options': 'DENY', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'", 'x-ai-collector-live': 'false' };
function secure(r, label) { for (const [k, v] of Object.entries(SECURITY)) assert.equal(r.headers[k], v, `${label}: header ${k}`); }
function envelope(r, status, code, label) {
  assert.equal(r.status, status, `${label}: status`); secure(r, label);
  assert.equal(typeof r.json?.error?.message, 'string', `${label}: error.message`); assert.equal(r.json.error.code, code, `${label}: error.code`);
}
const noLive = (v) => !JSON.stringify(v ?? null).includes('"live":true');

// §1 process
test('§1 server.mjs loads the outbound guard before anything else', () => {
  const first = readFileSync(join(APP, 'bridge/server.mjs'), 'utf8').split('\n').find((l) => /^import /.test(l));
  assert.match(first, /no-outbound\.mjs/);
});
test('§1 engine access: allowlist excludes every forbidden engine file', async () => {
  const ea = await mod('bridge/engine-access.mjs');
  for (const m of ea.ALLOWED_ENGINE_MODULES) for (const f of ea.FORBIDDEN_ENGINE_FILES) assert.ok(!f.test(m), `${m} is forbidden`);
});
test('§1 the outbound guard blocks outgoing connections, lookups and child programs', () => {
  const guard = pathToFileURL(join(APP, 'bridge/no-outbound.mjs')).href;
  const probe = `await import(${JSON.stringify(guard)}); const out = [];
for (const [n, f] of [['fetch', () => fetch('http://127.0.0.1:9/')], ['http', async () => (await import('node:http')).request('http://127.0.0.1:9/')], ['dns', async () => (await import('node:dns/promises')).lookup('example.com')], ['child', async () => (await import('node:child_process')).spawnSync('node', ['-v'])]]) {
  try { await f(); out.push(n + ':allowed'); } catch (e) { out.push(n + (/BLOCKED/.test(String(e?.message ?? e)) || /BLOCKED/.test(String(e?.cause?.message)) ? ':blocked' : ':other ' + e.message)); } }
console.log(out.join(' '));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', probe], { encoding: 'utf8' });
  assert.match(r.stdout, /fetch:blocked/); assert.match(r.stdout, /http:blocked/); assert.match(r.stdout, /dns:blocked/); assert.match(r.stdout, /child:blocked/);
});

// §2 gate
test('§2 origin is the one fixed value', () => assert.equal(gateMod.ALLOWED_ORIGIN, 'http://localhost:8080'));
test('§2.1 wrong Host: 403, no CORS', async () => {
  const r = await get('/status', { headers: { Host: `evil.example:${port}` } });
  envelope(r, 403, 'forbidden', 'host'); assert.equal(r.headers['access-control-allow-origin'], undefined);
});
test('§2.2 wrong or missing Origin: 403, no CORS', async () => {
  for (const o of ['http://localhost:4180', 'http://127.0.0.1:8080', 'null', null]) {
    const r = await get('/status', { headers: { Origin: o } });
    envelope(r, 403, 'forbidden', `origin ${o}`); assert.equal(r.headers['access-control-allow-origin'], undefined);
  }
});
test('§2.3 query string or fragment: 400', async () => envelope(await get('/status?x=1'), 400, 'invalid-input', 'query'));
test('§2.4 inexact paths: 404', async () => { for (const p of ['/Status', '/status/', '//status', '/%73tatus', '/nope']) envelope(await get(p), 404, 'not-found', p); });
test('§2.5 preflight: right method 204 with exact allow headers; wrong method 404', async () => {
  for (const [path, method] of Object.entries(ROUTES)) {
    const r = await raw('OPTIONS', path, { headers: { 'Access-Control-Request-Method': method, 'X-AI-Collector-Client': null } });
    assert.equal(r.status, 204, `${path} preflight`); assert.equal(r.headers['access-control-allow-methods'], method);
    assert.equal(r.headers['access-control-allow-headers'], method === 'POST' ? 'x-ai-collector-client, content-type' : 'x-ai-collector-client');
    assert.equal(r.headers['access-control-allow-origin'], ORIGIN);
    const wrong = await raw('OPTIONS', path, { headers: { 'Access-Control-Request-Method': method === 'GET' ? 'POST' : 'GET' } });
    assert.equal(wrong.status, 404, `${path} wrong preflight`);
  }
});
test('§2.6 every route refuses a missing client header (403) and a wrong origin (403)', async () => {
  for (const [path, method] of Object.entries(ROUTES)) {
    envelope(await raw(method, path, { headers: { 'X-AI-Collector-Client': null }, body: method === 'POST' ? {} : undefined }), 403, 'forbidden', `${path} header`);
    envelope(await raw(method, path, { headers: { Origin: 'http://localhost:4180' }, body: method === 'POST' ? {} : undefined }), 403, 'forbidden', `${path} origin`);
  }
});
test('§2.7 GET with a body: 413', async () => envelope(await raw('GET', '/status', { body: {} }), 413, 'too-large', 'get body'));
test('§2.8 wrong method: 405 with Allow', async () => {
  for (const [path, method] of Object.entries(ROUTES)) {
    const r = await raw(method === 'GET' ? 'POST' : 'GET', path, { body: method === 'GET' ? {} : undefined });
    if (method === 'GET') { assert.ok([405, 413].includes(r.status), path); continue; }
    envelope(r, 405, 'method-not-allowed', path); assert.equal(r.headers.allow, method);
  }
});
test('§2 every route is listed in /status offers', async () => {
  const offers = (await get('/status')).json.offers.join(' | ');
  for (const [path, method] of Object.entries(ROUTES)) {
    const listed = path.startsWith('/validate/') ? offers.includes(`${method} /validate/:type`) : offers.includes(`${method} ${path}`);
    assert.ok(listed, `${method} ${path} missing from offers`);
  }
});

// §3 bodies
test('§3 body rules: 415, 411, 413, 400 (empty, not JSON, array, forbidden key, too deep)', async () => {
  envelope(await post('/projects/create', { name: 'x' }, { headers: { 'Content-Type': 'text/plain' } }), 415, 'unsupported-media', '415');
  envelope(await post('/projects/create', { name: 'x' }, { headers: { 'Content-Length': null } }), 411, 'length-required', '411');
  envelope(await post('/projects/create', 'x'.repeat(65 * 1024)), 413, 'too-large', '413');
  envelope(await post('/projects/create', '', { headers: { 'Content-Length': '0' } }), 400, 'invalid-input', 'empty');
  envelope(await post('/projects/create', '{nope'), 400, 'invalid-input', 'not json');
  envelope(await post('/projects/create', '[1]'), 400, 'invalid-input', 'array');
  envelope(await post('/projects/create', '{"__proto__":{"a":1}}'), 400, 'invalid-input', 'proto');
  let deep = {}; for (let i = 0; i < 40; i++) deep = { d: deep };
  envelope(await post('/projects/create', deep), 400, 'invalid-input', 'deep');
});
test('§3 unknown fields refused with details', async () => {
  const r = await post('/projects/create', { name: 'Invented', extra: 1 });
  envelope(r, 400, 'invalid-input', 'unknown'); assert.ok(r.json.error.details.some((d) => /unknown field/.test(d)));
});

// §4 responses
test('§4 success: security headers, CORS, engine headers, never live', async () => {
  const r = await get('/status');
  assert.equal(r.status, 200); secure(r, 'status');
  assert.equal(r.headers['access-control-allow-origin'], ORIGIN); assert.match(r.headers.vary, /Origin/);
  assert.equal(r.headers['x-ai-collector-bridge'], '1'); assert.equal(r.headers['x-ai-collector-stage'], '1');
  assert.ok(noLive(r.json));
});
test('§4 refused bodies are never echoed', async () => {
  const r = await post('/projects/create', { name: 'x', secretfield: 'ECHO-ME-123' });
  assert.ok(!r.text.includes('ECHO-ME-123'));
});

// §6 facts
test('§6 /status: Stage 1, stages 2-5 locked, all permissions off, nothing live', async () => {
  const s = (await get('/status')).json;
  assert.equal(s.bridgeProtocol, 1); assert.equal(s.approvedStage, 1); assert.deepEqual(s.lockedStages, [2, 3, 4, 5]);
  assert.equal(s.pageReading, false); assert.equal(s.liveProviders, 0); assert.equal(s.live, false);
  assert.ok(Object.values(s.permissions).every((v) => v === false));
});
test('§6 /agents, /tasks, /skills shapes', async () => {
  assert.ok(Array.isArray((await get('/agents')).json.roles) || typeof (await get('/agents')).json.roles === 'object');
  assert.ok((await get('/tasks')).json.tasks);
  const sk = (await get('/skills')).json; assert.ok(sk.foundationSkills && sk.roleSkills);
});
test('§6 /validate/:type: 200 with ok false for an invalid item; masked errors; unknown type 404', async () => {
  const r = await post('/validate/lead-input', { leads: [{ id: '01001234567', adSet: 'test@example.com' }] });
  assert.equal(r.status, 200); assert.equal(r.json.ok, false); assert.equal(typeof r.json.errorCount, 'number');
  assert.ok(!/01001234567|test@example\.com/.test(r.text), 'values masked');
  envelope(await post('/validate/nope', {}), 404, 'not-found', 'validator');
});

// §6 analyzers
const ADS = ['Campaign name,Ad set name,Amount spent (EGP),Results,Result type,Impressions,Link clicks,Reach', 'Invented,Set A,300,12,Leads,20000,300,9000', 'Invented,Set B,500,0,Leads,30000,150,10000'].join('\n');
test('§6 analyzer envelope and result types', async () => {
  const contracts = (await get('/status')).json.contracts;
  const perf = await post('/analyze/performance', { csv: ADS });
  assert.equal(perf.status, 200); assert.equal(perf.json.live, false); assert.equal(perf.json.result.type, 'ai-collector-app-performance-view');
  const comp = await post('/analyze/competitors', fixtures.competitorInput());
  assert.equal(comp.status, 200, comp.text.slice(0, 200)); assert.equal(comp.json.result.type, 'ai-collector-competitor-analysis');
  assert.equal(comp.json.result.version, contracts['ai-collector-competitor-analysis']);
  const recs = await post('/recommend', { adRows: perf.json.result.rows.map(({ suggestion, warnings, ...r }) => r) });
  assert.equal(recs.status, 200, recs.text.slice(0, 200)); assert.equal(recs.json.result.type, 'ai-collector-campaign-recommendations');
  for (const r of [perf, comp, recs]) { assert.equal(typeof r.json.engineFunction, 'string'); assert.ok(noLive(r.json)); }
});
test('§6 performance: exactly one of csv or rows', async () => {
  envelope(await post('/analyze/performance', { csv: ADS, rows: [] }), 400, 'invalid-input', 'both');
  envelope(await post('/analyze/performance', {}), 400, 'invalid-input', 'neither');
});
test('§5/§6 research: 400 when invalid, 423 locked when valid; never 200', async () => {
  envelope(await post('/research', { nope: 1 }), 400, 'invalid-input', 'invalid research');
  const r = await post('/research', fixtures.input());
  envelope(r, 423, 'locked', 'valid research'); assert.match(r.json.error.message, /Stage 2/);
});
test('§6 orchestrator simulate: only {task}; never "approved"; never published', async () => {
  for (const task of Object.keys((await get('/tasks')).json.tasks)) {
    const r = await post('/orchestrator/simulate', { task });
    assert.equal(r.status, 200, task); assert.ok(['blocked', 'owner-review', 'ready-for-owner-review'].includes(r.json.result.decision), r.json.result.decision);
    assert.equal(r.json.result.published, false); assert.ok(noLive(r.json));
  }
  envelope(await post('/orchestrator/simulate', { task: 'audience-plan', brief: {} }), 400, 'invalid-input', 'brief');
  envelope(await post('/orchestrator/simulate', { task: 'x' }), 400, 'invalid-input', 'task');
});

// §5 privacy refusals
test('§5 privacy refusals are 400 invalid-input, masked; reason privacy (strict) and only on privacy', async () => {
  const cases = [
    await post('/projects/create', { name: 'Owner test@example.com' }),
    await post('/analyze/leads', { leads: [{ id: '01001234567', adSet: 'A', receivedAt: '2026-12-01T10:00:00Z', outcome: 'won', answers: {} }] }),
  ];
  for (const r of cases) {
    envelope(r, 400, 'invalid-input', 'privacy'); assert.ok(!/test@example\.com|01001234567/.test(r.text), 'masked');
    if ('reason' in r.json.error || STRICT) assert.equal(r.json.error.reason, 'privacy');
  }
  const plain = await post('/projects/create', { name: '' });
  envelope(plain, 400, 'invalid-input', 'non-privacy'); assert.equal(plain.json.error.reason, undefined);
});

// §6 store and §7 audit
const auditCount = async () => (await get('/audit')).json.records.length;
test('§6/§7 store: writes add exactly one audit record, reads and refusals add none; chain ok', async () => {
  const st = (await get('/store/status')).json; assert.equal(st.available, true); assert.equal(st.integrity, true);
  let n = await auditCount();
  const A = (await post('/projects/create', { name: 'Invented contract A' })).json.project; assert.match(A.id, /^[0-9a-f-]{36}$/);
  assert.equal(await auditCount(), ++n);
  const B = (await post('/projects/create', { name: 'Invented contract B' })).json.project; n++;
  await get('/projects'); await post('/projects/items', { projectId: A.id }); assert.equal(await auditCount(), n, 'reads add none');
  await post('/projects/create', { name: 'x test@example.com' }); assert.equal(await auditCount(), n, 'refusal adds none');
  const perf = (await post('/analyze/performance', { csv: ADS })).json.result;
  const saved = await post('/projects/items/save', { projectId: A.id, title: 'Invented performance', result: perf });
  assert.equal(saved.status, 200); assert.deepEqual(Object.keys(saved.json.item).sort(), ['id', 'title', 'type']); assert.equal(await auditCount(), ++n);
  envelope(await post('/projects/items/save', { projectId: A.id, title: 't', result: { ...perf, live: true } }), 400, 'invalid-input', 'live result');
  envelope(await post('/projects/items/save', { projectId: A.id, title: 't', result: { type: 'made-up', version: 1 } }), 400, 'invalid-input', 'unknown format');
  envelope(await post('/projects/items', { projectId: 'not-a-uuid' }), 400, 'invalid-input', 'bad id');
  const itemsA = (await post('/projects/items', { projectId: A.id })).json.items, itemsB = (await post('/projects/items', { projectId: B.id })).json.items;
  assert.equal(itemsA.length, 1); assert.equal(itemsB.length, 0, 'project isolation');
  for (const k of ['id', 'kind', 'title', 'type', 'createdAt', 'result']) assert.ok(k in itemsA[0], k);
  const ap = await post('/approvals/record', { projectId: A.id, action: 'recommendation.stop', text: 'Stop Set B (invented)', decision: 'approve' });
  assert.equal(ap.status, 200); assert.match(ap.json.note, /Nothing was published/); assert.equal(await auditCount(), ++n);
  const list = (await post('/approvals/list', { projectId: A.id })).json.approvals; assert.equal(list.length, 1); assert.equal(list[0].usedAt ?? null, null);
  envelope(await post('/approvals/record', { action: 'Bad Action', text: 't', decision: 'approve' }), 400, 'invalid-input', 'action');
  envelope(await post('/approvals/record', { action: 'a.b', text: 't', decision: 'maybe' }), 400, 'invalid-input', 'decision');
  const bk = await post('/store/backup', {}); assert.equal(bk.status, 200); assert.match(bk.json.backup.file, /^collector-.*\.db$/); assert.equal(await auditCount(), ++n);
  const audit = (await get('/audit')).json; assert.equal(audit.chain.ok, true);
  assert.ok(audit.records[0].seq > audit.records[audit.records.length - 1].seq, 'newest first');
  for (const k of ['seq', 'at', 'actor', 'action', 'projectId', 'detail', 'hash']) assert.ok(k in audit.records[0], k);
  assert.ok(!JSON.stringify(audit).includes('test@example.com'));
});

// Extensions: run only when the route exists.
const has = (p) => Object.hasOwn(ROUTES, p);
test('§6 ext: project archive and restore (App interface)', { skip: !has('/projects/archive') && 'route not present' }, async () => {
  const P = (await post('/projects/create', { name: 'Invented archive' })).json.project;
  let n = await auditCount();
  const a = await post('/projects/archive', { projectId: P.id }); assert.equal(a.status, 200); assert.equal(a.json.project.archived, true); assert.equal(await auditCount(), ++n);
  const r = await post('/projects/restore', { projectId: P.id }); assert.equal(r.status, 200); assert.equal(r.json.project.archived, false); assert.equal(await auditCount(), ++n);
  envelope(await post('/projects/archive', { projectId: '00000000-0000-0000-0000-000000000000' }), 400, 'invalid-input', 'unknown project');
});
test('§6 ext: backup list and restore (App interface)', { skip: !has('/store/restore') && 'route not present' }, async () => {
  await post('/store/backup', {});
  const list = (await get('/store/backups')).json.backups; assert.ok(list.length >= 1);
  for (const k of ['file', 'bytes', 'createdAt', 'safetyCopy']) assert.ok(k in list[0], k);
  for (const bad of ['../collector.db', 'collector.db', 'x.db']) envelope(await post('/store/restore', { file: bad }), 400, 'invalid-input', `restore ${bad}`);
  const pick = list.find((b) => !b.safetyCopy);
  const r = await post('/store/restore', { file: pick.file }); assert.equal(r.status, 200, r.text.slice(0, 200));
  const audit = (await get('/audit')).json; assert.equal(audit.chain.ok, true); assert.equal(audit.records[0].action, 'store.restore');
  assert.ok((await get('/store/backups')).json.backups.some((b) => b.safetyCopy), 'safety copy kept');
});
test('§6 ext: AI Connector routes never live, 423 above the approved stage', async (t) => {
  const conn = Object.keys(ROUTES).filter((p) => /connector|\/ai\b|\/ai\//i.test(p));
  if (!conn.length) return t.skip('no connector route present');
  for (const p of conn) {
    const r = ROUTES[p] === 'GET' ? await get(p) : await post(p, { provider: 'live', live: true });
    assert.ok(noLive(r.json), `${p} said live`); assert.notEqual(r.status, 500, `${p} 500`);
    if (ROUTES[p] === 'POST') assert.ok([400, 423].includes(r.status), `${p} live request must be refused, got ${r.status}`);
  }
});

test('§6 ext: connector preview masks, run needs the exact previewed hash (Marketing Intelligence)', { skip: !has('/connector/run') && 'route not present' }, async () => {
  const st = await get('/connector/status'); assert.equal(st.status, 200); assert.equal(st.json.live, false); assert.equal(st.json.result.keyHeld, false);
  const pv = await post('/connector/preview', { prompt: 'Summarise for test@example.com and 01001234567 (invented)' });
  assert.equal(pv.status, 200, pv.text.slice(0, 200)); assert.ok(!/test@example\.com|01001234567/.test(pv.text), 'masked'); assert.match(pv.json.result.hash, /^[0-9a-f]{64}$/);
  envelope(await post('/connector/run', { prompt: 'x' }), 403, 'not-approved', 'no hash');
  envelope(await post('/connector/run', { prompt: 'something else', approvedHash: pv.json.result.hash }), 403, 'not-approved', 'other text');
  const run = await post('/connector/run', { prompt: 'Summarise for test@example.com and 01001234567 (invented)', approvedHash: pv.json.result.hash });
  assert.equal(run.status, 200, run.text.slice(0, 200)); assert.equal(run.json.live, false); assert.ok(noLive(run.json));
  envelope(await post('/connector/preview', { prompt: 'x', provider: 'live' }), 400, 'invalid-input', 'no provider choice');
});
