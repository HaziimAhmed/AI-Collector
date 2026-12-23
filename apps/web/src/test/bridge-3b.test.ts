// Phase 3, Step 3b: GET /agents, GET /tasks, GET /skills and POST /validate/:type.
// The bridge runs in its own guarded process; answers are compared with the
// engine's own code run in another process.
import { homedir } from 'node:os';
import { readdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SAMPLES } from '@/api/engine-samples';
import { COMPETITOR_INPUT, DEMO_INPUT, generateLeads } from '@/api/mock/demo-inputs';
import { BRIDGE, ENGINE, FAKE_SECRETS, call, engine, engineSnapshot, postJson, startHarness, type Reply } from './bridge-helpers';
import { enginePresent, needEngine } from './engine-presence';
// @ts-expect-error plain JavaScript module without types
import { engineFingerprint } from '../../scripts/engine-fingerprint.mjs';

const GET_ROUTES = ['/agents', '/tasks', '/skills'];
const TYPES = ['research-input', 'research-output', 'audience-plan', 'competitor-input', 'lead-input'] as const;
const FN = { 'research-input': ['src/intel/research.mjs', 'validateResearchInput', false], 'research-output': ['src/intel/research.mjs', 'validateResearchOutput', true],
  'audience-plan': ['src/intel/meta-tests.mjs', 'validateAudiencePlan', false], 'competitor-input': ['src/intel/competitors.mjs', 'validateCompetitorInput', true],
  'lead-input': ['src/intel/leads.mjs', 'validateLeadInput', true] } as const;
const ROLE_FIELDS = ['source', 'agent', 'also', 'skill', 'runner', 'needs', 'after', 'reads', 'outputType', 'reviews', 'job'];

describe('bridge Step 3b', () => {
  let port = 0;
  let stop = () => {};
  let before: ReturnType<typeof engineSnapshot> | null = null;
  const replies: Reply[] = [];
  const track = async (p: Promise<Reply>) => { const r = await p; replies.push(r); return r; };
  const get = (path: string, headers: Record<string, string | undefined> = {}) => track(call(port, { path, headers }));
  const post = (type: string, value: unknown, headers: Record<string, string | undefined> = {}) => track(postJson(port, type, value, headers));
  const raw = (o: Parameters<typeof call>[1]) => track(call(port, o));

  beforeAll(async () => {
    if (!enginePresent) return;
    before = engineSnapshot();
    const h = await startHarness(FAKE_SECRETS);
    port = h.port;
    stop = () => h.child.kill();
  }, 30000);
  afterAll(() => stop());

  describe('answers equal the engine', () => {
    it('GET /agents: the 14 engine roles (allowed fields only), checkRegistry and LOCKED', async (ctx) => {
      needEngine(ctx);
      const r = await get('/agents');
      expect(r.status).toBe(200);
      const expected = engine<{ roles: Record<string, unknown>; problems: string[] }>(`
        const r = await mod('src/orchestration/registry.mjs');
        const roles = Object.fromEntries(Object.entries(r.ROLES).map(([id, role]) => [id, Object.fromEntries(input.filter((k) => k in role).map((k) => [k, role[k]]))]));
        return { roles, problems: r.checkRegistry() };`, ROLE_FIELDS);
      const body = r.json();
      expect(Object.keys(body.roles)).toHaveLength(14);
      expect(body.roles).toEqual(JSON.parse(JSON.stringify(expected.roles)));
      expect(body.registryProblems).toEqual(expected.problems);
      expect(body.permissions).toEqual({ web: false, spend: false, publish: false, external: false });
      for (const role of Object.values(body.roles as Record<string, object>)) for (const k of Object.keys(role)) expect(ROLE_FIELDS).toContain(k);
      expect(r.headers['x-ai-collector-live']).toBe('false');
    });

    it('GET /tasks: TASKS and the order from plan(task)', async (ctx) => {
      needEngine(ctx);
      const r = await get('/tasks');
      const expected = engine<unknown>(`
        const r = await mod('src/orchestration/registry.mjs'); const o = await mod('src/orchestration/orchestrator.mjs');
        return Object.fromEntries(Object.entries(r.TASKS).map(([n, roles]) => [n, { roles, order: o.plan(n) }]));`);
      expect(r.status).toBe(200);
      expect(r.json()).toEqual({ tasks: expected });
      expect(Object.keys(r.json().tasks)).toEqual(['audience-plan', 'lead-review', 'performance-report']);
    });

    it('GET /skills: the 8 foundation skill files (name and first heading only) and the role skills', async (ctx) => {
      needEngine(ctx);
      const r = await get('/skills');
      const dir = join(ENGINE, 'docs/foundation/skills');
      const files = readdirSync(dir).filter((f) => f.endsWith('.md')).sort();
      expect(files).toHaveLength(8);
      const body = r.json();
      expect(body.foundationSkills).toEqual(files.map((f) => ({ id: f.slice(0, -3), title: readFileSync(join(dir, f), 'utf8').split(/\r?\n/)[0].replace(/^#\s+/, '').trim() })));
      expect(body.roleSkills).toEqual({ 'market-research': 'market-and-competitor-research', 'competitor-analysis': 'market-and-competitor-research' });
      expect(r.body).not.toMatch(/\.md|docs\/|\\\\|[A-Za-z]:\//);
      for (const s of body.foundationSkills) expect(Object.keys(s).sort()).toEqual(['id', 'title']);
    });

    it('POST /validate/:type gives exactly the engine checker result, valid and invalid', async (ctx) => {
      needEngine(ctx);
      const valid: Record<string, unknown> = {
        'research-input': DEMO_INPUT, 'research-output': SAMPLES.research.data, 'audience-plan': SAMPLES.plans['4:60'].data,
        'competitor-input': COMPETITOR_INPUT, 'lead-input': { leads: generateLeads() },
      };
      const invalid: Record<string, unknown> = {
        'research-input': { product: '', geography: [] }, 'research-output': { type: 'ai-collector-audience-research', version: 1 },
        'audience-plan': { adSets: 'no' }, 'competitor-input': { competitors: 'a', extra: 1 }, 'lead-input': { leads: [{ id: 'bad id!', outcome: 'maybe' }] },
      };
      for (const type of TYPES) {
        for (const [label, item] of [['valid', valid[type]], ['invalid', invalid[type]]] as const) {
          const r = await post(type, item);
          expect(r.status, `${type} ${label}`).toBe(200);
          const [file, fn, withNow] = FN[type];
          const errors = engine<string[]>(`const m = await mod(${JSON.stringify(file)}); return m.${fn}(input${withNow ? ', { now: new Date() }' : ''}).errors;`, item);
          const body = r.json();
          expect(body, `${type} ${label}`).toMatchObject({ type, engineFunction: fn, ok: errors.length === 0, errorCount: errors.length, truncated: errors.length > 50 });
          expect(body.errors, `${type} ${label}`).toEqual(errors.slice(0, 50).map((e) => e.slice(0, 300)));
          expect(body.ok, `${type} ${label}`).toBe(label === 'valid');
        }
      }
    });

    it('long error lists are cut to 50 items of at most 300 letters', async (ctx) => {
      needEngine(ctx);
      const many = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`k${i}${'x'.repeat(400)}`, 1]));
      const body = (await post('research-input', many)).json();
      expect(body.ok).toBe(false);
      expect(body.errors).toHaveLength(50);
      expect(body.truncated).toBe(true);
      expect(body.errorCount).toBeGreaterThan(50);
      for (const e of body.errors) expect(e.length).toBeLessThanOrEqual(300);
    });

    it('GET /status still behaves as in Step 3a', async (ctx) => {
      needEngine(ctx);
      const r = await get('/status');
      expect(r.status).toBe(200);
      expect(r.json()).toMatchObject({ approvedStage: 1, lockedStages: [2, 3, 4, 5], live: false, liveProviders: 0 });
    });
  });

  describe('unauthorized requests', () => {
    it('every new route refuses a wrong, missing or null Origin, a forged Host and a missing client header', async (ctx) => {
      needEngine(ctx);
      const tries: (() => Promise<Reply>)[] = [];
      for (const path of GET_ROUTES) {
        for (const origin of [undefined, 'null', 'http://127.0.0.1:8080', 'http://evil.test', 'https://localhost:8080']) tries.push(() => get(path, { Origin: origin }));
        tries.push(() => get(path, { Host: 'evil.test' }), () => get(path, { 'X-AI-Collector-Client': undefined }));
      }
      for (const type of TYPES) {
        for (const origin of [undefined, 'null', 'http://127.0.0.1:8080', 'http://evil.test']) tries.push(() => post(type, {}, { Origin: origin }));
        tries.push(() => post(type, {}, { Host: `evil.test:${port}` }), () => post(type, {}, { 'X-AI-Collector-Client': undefined }), () => post(type, {}, { 'X-AI-Collector-Client': 'curl' }));
      }
      for (const t of tries) {
        const r = await t();
        expect(r.status).toBe(403);
        expect(r.json().error.code).toBe('forbidden');
      }
      // Wrong Host or Origin: no CORS header, so another website cannot read the refusal.
      expect((await get('/agents', { Origin: 'http://evil.test' })).headers['access-control-allow-origin']).toBeUndefined();
      expect((await post('lead-input', {}, { Host: 'evil.test' })).headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  describe('unexpected routes and methods', () => {
    it('unknown addresses and checker types are 404; wrong methods are 405; query strings are 400', async (ctx) => {
      needEngine(ctx);
      for (const path of ['/validate', '/validate/', '/validate/x', '/validate/report', '/validate/lead-quality', '/validate/recommendations',
        '/validate/../policy', '/validate/%2e%2e', '/validate/research-input/extra', '/VALIDATE/research-input', '/validate/Research-Input',
        '/validate//research-input', '/validate/research-input/', '/research/', '/orchestrator', '/agents/', '/tasks/x', '/skills/advertising-copy']) {
        const r = await raw({ path, method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } });
        expect(r.status, path).toBe(404);
        expect((await raw({ path })).status, `GET ${path}`).toBe(404);
      }
      for (const path of GET_ROUTES) {
        for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
          const r = await raw({ path, method });
          expect(r.status, `${method} ${path}`).toBe(405);
          expect(r.headers.allow).toBe('GET');
        }
      }
      for (const method of ['GET', 'PUT', 'DELETE', 'PATCH']) {
        const r = await raw({ path: '/validate/research-input', method });
        expect(r.status, method).toBe(405);
        expect(r.headers.allow).toBe('POST');
      }
      for (const path of ['/agents?x=1', '/validate/research-input?debug=1', '/tasks#x']) expect((await raw({ path })).status, path).toBe(400);
    });

    it('the browser permission check is granted per route and method only', async (ctx) => {
      needEngine(ctx);
      const pre = (path: string, method: string, origin = 'http://localhost:8080') => raw({ path, method: 'OPTIONS', headers: { Origin: origin, 'X-AI-Collector-Client': undefined, 'Access-Control-Request-Method': method } });
      const ok = await pre('/validate/lead-input', 'POST');
      expect(ok.status).toBe(204);
      expect(ok.headers['access-control-allow-methods']).toBe('POST');
      expect(ok.headers['access-control-allow-headers']).toBe('x-ai-collector-client, content-type');
      expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:8080');
      expect(ok.headers['access-control-allow-credentials']).toBeUndefined();
      const g = await pre('/agents', 'GET');
      expect(g.status).toBe(204);
      expect(g.headers['access-control-allow-headers']).toBe('x-ai-collector-client');
      expect((await pre('/validate/lead-input', 'GET')).status).toBe(404);
      expect((await pre('/agents', 'POST')).status).toBe(404);
      expect((await pre('/validate/report', 'POST')).status).toBe(404);
      const evil = await pre('/validate/lead-input', 'POST', 'http://evil.test');
      expect(evil.status).toBe(403);
      expect(evil.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  describe('unsafe inputs', () => {
    const send = (body: string | Buffer, headers: Record<string, string | undefined> = {}, autoLength = true) =>
      raw({ method: 'POST', path: '/validate/research-input', body, autoLength, headers: { 'Content-Type': 'application/json', ...headers } });

    it('refuses the wrong content type, missing length, oversize and cut or overlong bodies', async (ctx) => {
      needEngine(ctx);
      for (const type of [undefined, 'text/plain', 'application/json; charset=latin1', 'application/jsonx', 'multipart/form-data', 'application/x-www-form-urlencoded']) {
        expect((await send('{}', { 'Content-Type': type })).status, String(type)).toBe(415);
      }
      expect((await send('{"a":1}', {}, false)).status).toBe(411); // no Content-Length: Node sends it chunked
      expect((await send('{"a":1}', { 'Transfer-Encoding': 'chunked' }, false)).status).toBe(411);
      expect((await send('x'.repeat(64 * 1024 + 1))).status).toBe(413);
      expect((await send('{}', { 'Content-Length': String(64 * 1024 + 1) }, false)).status).toBe(413); // refused from the header alone
      expect((await raw({ method: 'POST', path: '/validate/research-input', headers: { 'Content-Type': 'application/json', 'Content-Length': '0' } })).status).toBe(400); // empty
      // Claims 5 bytes but sends more: only 5 are read, which is not valid JSON.
      expect((await send('{"product":"a"}', { 'Content-Length': '5' }, false).catch(() => ({ status: 400 } as Reply))).status).toBe(400);
    });

    it('a refused large body always gets its answer, also while the client is still sending', async (ctx) => {
      needEngine(ctx);
      const body = 'x'.repeat(8_000_000); // closing too early lost about 1 answer in 5 at this size
      for (let i = 0; i < 40; i += 1) {
        const r = await send(body);
        expect(r.status).toBe(413);
        expect(r.json().error.code).toBe('too-large');
      }
    });

    it('answers at once when the length alone is too large, then closes the connection by itself', async (ctx) => {
      needEngine(ctx);
      const started = Date.now();
      const seen = await new Promise<{ answer: string; answeredAfter: number; closedAfter: number }>((ok, fail) => {
        let answer = ''; let answeredAfter = -1;
        // Sends 1 of the 70,000 promised bytes, then stays silent and never closes.
        const s = net.connect({ port, host: '127.0.0.1', allowHalfOpen: true }, () => s.write(`POST /validate/research-input HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nOrigin: http://localhost:8080\r\nX-AI-Collector-Client: app\r\nContent-Type: application/json\r\nContent-Length: 70000\r\n\r\nx`));
        s.on('data', (c) => { answer += c; if (answeredAfter < 0) answeredAfter = Date.now() - started; });
        s.on('error', fail);
        s.on('end', () => { ok({ answer, answeredAfter, closedAfter: Date.now() - started }); s.destroy(); });
      });
      expect(seen.answer).toMatch(/^HTTP\/1\.1 413 /);
      expect(seen.answer).toMatch(/connection: close/i);
      expect(seen.answeredAfter).toBeLessThan(1500); // it does not wait for the rest
      expect(seen.closedAfter).toBeLessThan(4500); // and it does not wait forever
    });

    it('refuses invalid UTF-8, malformed JSON, non-objects, forbidden keys, deep nesting and too many values', async (ctx) => {
      needEngine(ctx);
      const deep = '{"a":'.repeat(40) + '1' + '}'.repeat(40);
      const wide = JSON.stringify({ a: Array.from({ length: 20001 }, () => 0) });
      for (const [label, body] of [
        ['bad utf8', Buffer.from([0x7b, 0x22, 0x61, 0x22, 0x3a, 0x22, 0xff, 0xfe, 0x22, 0x7d])], ['malformed', '{'], ['trailing', '{}x'],
        ['array', '[]'], ['null', 'null'], ['number', '1'], ['string', '"x"'], ['true', 'true'],
        ['__proto__', '{"__proto__":{"polluted":1}}'], ['nested constructor', '{"a":{"b":[{"constructor":1}]}}'], ['prototype', '{"prototype":{}}'],
        ['deep', deep], ['too many values', wide],
      ] as const) {
        const r = await send(body);
        expect(r.status, label).toBe(400);
        expect(r.json().error.code, label).toBe('invalid-input');
        expect(r.body, label).not.toContain('polluted');
      }
      // Nothing was polluted inside the bridge: it still answers normally.
      expect((await post('research-input', DEMO_INPUT)).json().ok).toBe(true);
    });

    it('allows at most 4 checks at once, and times out a slow body', async (ctx) => {
      needEngine(ctx);
      const open: http.ClientRequest[] = [];
      const opened = Array.from({ length: 4 }, () => new Promise<void>((ready) => {
        const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/validate/research-input', setHost: false,
          headers: { Host: `127.0.0.1:${port}`, Origin: 'http://localhost:8080', 'X-AI-Collector-Client': 'app', 'Content-Type': 'application/json', 'Content-Length': '100' } });
        req.on('error', () => {});
        req.on('response', (res) => res.resume());
        req.write('{');
        open.push(req);
        setTimeout(ready, 150);
      }));
      await Promise.all(opened);
      const fifth = await post('research-input', DEMO_INPUT);
      expect(fifth.status).toBe(429);
      expect(fifth.json().error.code).toBe('busy');
      // The four slow bodies are timed out by the bridge (408) after 2 seconds.
      const statuses = await Promise.all(open.map((req) => new Promise<number>((done) => { req.on('response', (res) => done(res.statusCode!)); req.on('close', () => done(-1)); })));
      for (const s of statuses) expect([408, -1]).toContain(s);
      expect((await post('research-input', DEMO_INPUT)).status).toBe(200);
    }, 60000);

    it('never repeats personal data that was sent in', async (ctx) => {
      needEngine(ctx);
      const r = await post('lead-input', { 'owner@example.com': 1, '+20 100 123 4567': 2, leads: [{ id: 'jane.doe@example.org', adSet: 'A', receivedAt: '2026-11-01T00:00:00Z', answers: { budgetFit: 'yes', timeline: 'now' }, outcome: 'qualified' }] });
      expect(r.status).toBe(200);
      expect(r.json().ok).toBe(false);
      expect(r.body).not.toMatch(/owner@example\.com|jane\.doe|100 123 4567/);
      expect(r.body).toMatch(/\[email\]|\[number\]/);
    });
  });

  describe('isolation', () => {
    it('no secret, environment value, folder path or live claim in any answer', (ctx) => {
      needEngine(ctx);
      expect(replies.length).toBeGreaterThan(150);
      for (const r of replies) {
        const all = r.body + JSON.stringify(r.headers);
        for (const s of Object.values(FAKE_SECRETS)) expect(all).not.toContain(s);
        expect(all).not.toMatch(/[A-Za-z]:\\\\|\/Users\/|\/home\//);
        expect(all).not.toContain(JSON.stringify(homedir()).slice(1, -1));
        expect(all).not.toMatch(/"live":\s*true/);
        expect(r.headers['x-ai-collector-live'], `${r.status} ${r.body}`).toBe('false');
        expect(r.headers['set-cookie']).toBeUndefined();
      }
    });

    it('the bridge never runs the orchestrator and never touches the research gateway', () => {
      for (const file of readdirSync(BRIDGE).filter((f) => f.endsWith('.mjs'))) {
        const src = readFileSync(join(BRIDGE, file), 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n'); // code, not comments
        // Step 3D: only analyze.mjs may call the orchestrator run() (offline runner) and runAudienceResearch (placeholder provider, fixed invented brief).
        // offline-runner.mjs may call runAudienceResearch with its placeholder provider (no AI), nothing else.
        const rule = file === 'analyze.mjs' ? /runPipeline|createGateway/ : file === 'offline-runner.mjs' ? /\brun\s*\(|\brunTask\b|runPipeline|createGateway/ : /\brun\s*\(|\brunTask\b|runAudienceResearch|runPipeline|createGateway/;
        expect(src, file).not.toMatch(rule);
        if (file !== 'engine-access.mjs') expect(src, file).not.toMatch(/gateway/i);
      }
      const access = readFileSync(join(BRIDGE, 'engine-access.mjs'), 'utf8');
      expect(access.match(/await load\('([^']+)'\)/g)!.map((m) => m.slice(12, -2)).every((p) => !/gateway|adapters|f4|isolation|run\.mjs/.test(p))).toBe(true);
    });

    it('leaves the engine repository unchanged', (ctx) => {
      needEngine(ctx);
      expect(engineSnapshot()).toEqual(before);
      // The engine checked out is the one the saved samples were made from (npm run samples).
      expect(engineFingerprint(ENGINE)).toBe(SAMPLES.about.engineFingerprint);
    });
  });
});
