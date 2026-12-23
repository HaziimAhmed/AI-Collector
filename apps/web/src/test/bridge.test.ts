// Phase 3, Step 3a: the bridge skeleton, security gate, outbound guard, engine
// import allowlist and GET /status. Each bridge runs in its OWN Node process
// with the outbound guard loaded first; these tests talk to it over HTTP.
import { homedir } from 'node:os';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ENGINE_CONTRACTS } from '@/api/types';
import { enginePresent, needEngine } from './engine-presence';

const APP = resolve(__dirname, '../..');
const BRIDGE = resolve(APP, 'bridge');
const ENGINE = resolve(APP, '../..'); // the bridge's fixed engine location
const ORIGIN = 'http://localhost:8080';
const FAKE_SECRETS = { ANTHROPIC_API_KEY: 'sk-ant-FAKE-must-not-leak', OPENAI_API_KEY: 'sk-FAKE-must-not-leak', META_ACCESS_TOKEN: 'EAAFAKEmustnotleak' };

interface Reply { status: number; headers: http.IncomingHttpHeaders; body: string; json: () => any }

/** A raw HTTP request with full control of Host and Origin (fetch cannot set them). */
function call(port: number, { method = 'GET', path = '/status', headers = {}, body }: { method?: string; path?: string; headers?: Record<string, string | undefined>; body?: string } = {}): Promise<Reply> {
  const base: Record<string, string> = { Host: `127.0.0.1:${port}`, Origin: ORIGIN, 'X-AI-Collector-Client': 'app' };
  const all = { ...base, ...(body !== undefined ? { 'Content-Length': String(Buffer.byteLength(body)) } : {}), ...headers } as Record<string, string | undefined>;
  for (const k of Object.keys(all)) if (all[k] === undefined) delete all[k];
  return new Promise((ok, fail) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: all as Record<string, string>, setHost: false }, (res) => {
      let text = '';
      res.on('data', (c) => { text += c; });
      res.on('end', () => ok({ status: res.statusCode!, headers: res.headers, body: text, json: () => JSON.parse(text) }));
    });
    req.on('error', fail);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

/** Starts the bridge (guard first) on a free port in its own process. */
function startHarness(env: Record<string, string> = {}): Promise<{ port: number; child: ChildProcess; guarded: boolean }> {
  const script = `
    const { createBridge } = await import(${JSON.stringify(pathToFileURL(join(BRIDGE, 'app.mjs')).href)});
    const s = await createBridge({ dataDir: process.argv.at(-1) });
    s.listen(0, '127.0.0.1', () => console.log('READY ' + s.address().port + ' ' + (globalThis.__AIC_BRIDGE_OUTBOUND_GUARD__ === true)));`;
  const dataDir = mkdtempSync(join(tmpdir(), 'aic-store-')); // never the owner's store
  const child = spawn(process.execPath, ['--import', pathToFileURL(join(BRIDGE, 'no-outbound.mjs')).href, '--input-type=module', '-e', script, dataDir], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((ok, fail) => {
    let out = '';
    child.stdout!.on('data', (c) => { out += c; const m = out.match(/READY (\d+) (true|false)/); if (m) ok({ port: Number(m[1]), child, guarded: m[2] === 'true' }); });
    child.stderr!.on('data', (c) => { out += c; });
    child.on('exit', (code) => fail(new Error(`bridge exited ${code}: ${out}`)));
  });
}

const engineSnapshot = () => ({
  policy: readFileSync(join(ENGINE, 'engine/policy.mjs'), 'utf8'),
  status: execFileSync('git', ['-C', ENGINE, 'status', '--porcelain'], { encoding: 'utf8' }),
  head: execFileSync('git', ['-C', ENGINE, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
});

describe('bridge: GET /status and the security gate', () => {
  let bridge: { port: number; child: ChildProcess; guarded: boolean } | null = null;
  let before: ReturnType<typeof engineSnapshot> | null = null;
  const replies: Reply[] = [];
  const req = async (o?: Parameters<typeof call>[1]) => { const r = await call(bridge!.port, o); replies.push(r); return r; };

  beforeAll(async () => {
    if (!enginePresent) return;
    before = engineSnapshot();
    bridge = await startHarness(FAKE_SECRETS);
  }, 30000);
  afterAll(() => { bridge?.child.kill(); });

  it('runs with the outbound guard loaded', (ctx) => {
    needEngine(ctx);
    expect(bridge!.guarded).toBe(true);
  });

  it('GET /status reports the real engine facts, never live', async (ctx) => {
    needEngine(ctx);
    const r = await req();
    expect(r.status).toBe(200);
    const body = r.json();
    const policyStage = Number(readFileSync(join(ENGINE, 'engine/policy.mjs'), 'utf8').match(/approvedStage:\s*(\d+)/)![1]);
    expect(body).toMatchObject({
      bridgeProtocol: 1, approvedStage: policyStage, lockedStages: [2, 3, 4, 5], pageReading: false,
      permissions: { web: false, spend: false, publish: false, external: false }, liveProviders: 0, live: false, offers: expect.arrayContaining(['GET /status', 'GET /agents', 'GET /tasks', 'GET /skills', 'POST /validate/:type', 'POST /analyze/leads', 'POST /orchestrator/simulate']),
    });
    expect(body.contracts).toEqual(ENGINE_CONTRACTS);
    expect(body.engineCommit).toBe(before!.head); // read from .git files, no git program
    expect(body.engineBranch ?? '').toBe(execFileSync('git', ['-C', ENGINE, 'branch', '--show-current'], { encoding: 'utf8' }).trim());
  });

  it('answers with the safe headers and exactly one allowed origin', async (ctx) => {
    needEngine(ctx);
    const r = await req();
    expect(r.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(r.headers['access-control-allow-credentials']).toBeUndefined();
    expect(r.headers['set-cookie']).toBeUndefined();
    expect(r.headers.vary).toBe('Origin');
    expect(r.headers['x-ai-collector-live']).toBe('false');
    expect(r.headers['x-ai-collector-stage']).toBe('1');
    expect(r.headers['x-ai-collector-engine']).toBe(before!.head);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['content-type']).toMatch(/^application\/json/);
  });

  it('refuses every origin except http://localhost:8080, with no CORS headers', async (ctx) => {
    needEngine(ctx);
    for (const origin of [undefined, 'null', '', 'http://127.0.0.1:8080', 'https://localhost:8080', 'http://localhost:8081', 'http://localhost',
      'http://localhost:8080/', 'http://localhost:8080.evil.test', 'http://evil.test', 'HTTP://LOCALHOST:8080', 'file://']) {
      const r = await req({ headers: { Origin: origin } });
      expect(r.status, String(origin)).toBe(403);
      expect(r.json().error.code).toBe('forbidden');
      expect(r.headers['access-control-allow-origin'], String(origin)).toBeUndefined();
    }
  });

  it('refuses a forged Host (DNS rebinding) and a missing or wrong client header', async (ctx) => {
    needEngine(ctx);
    for (const host of ['evil.test', `evil.test:${bridge!.port}`, '127.0.0.1:1', `0.0.0.0:${bridge!.port}`, `[::1]:${bridge!.port}`, '']) {
      expect((await req({ headers: { Host: host } })).status, host).toBe(403);
    }
    expect((await req({ headers: { Host: `localhost:${bridge!.port}` } })).status).toBe(200);
    expect((await req({ headers: { 'X-AI-Collector-Client': undefined } })).status).toBe(403);
    expect((await req({ headers: { 'X-AI-Collector-Client': 'curl' } })).status).toBe(403);
  });

  it('offers no other endpoint and no other method', async (ctx) => {
    needEngine(ctx);
    for (const path of ['/', '/validate', '/validate/', '/validate/report', '/agents/', '/Tasks', '/skills/x', '/status/', '//status', '/STATUS', '/./status', '/x/../status', '/status%2f', '/%73tatus', 'http://evil.test/status']) {
      expect((await req({ path })).status, path).toBe(404);
    }
    expect((await req({ path: '/status?debug=1' })).status).toBe(400);
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
      const r = await req({ method });
      expect(r.status, method).toBe(405);
      expect(r.headers.allow).toBe('GET');
    }
    expect((await req({ method: 'GET', body: '{}', headers: { 'Content-Type': 'application/json' } })).status).toBe(413);
    expect((await req({ path: '/research', method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } })).status).toBe(400); // Step 3D: a route; invalid input
  });

  it('answers the browser permission check for GET /status only', async (ctx) => {
    needEngine(ctx);
    const ok = await req({ method: 'OPTIONS', headers: { 'X-AI-Collector-Client': undefined, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'x-ai-collector-client' } });
    expect(ok.status).toBe(204);
    expect(ok.headers['access-control-allow-methods']).toBe('GET');
    expect(ok.headers['access-control-allow-headers']).toBe('x-ai-collector-client');
    expect(ok.headers['access-control-allow-credentials']).toBeUndefined();
    expect((await req({ method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'POST' } })).status).toBe(404);
    const evil = await req({ method: 'OPTIONS', headers: { Origin: 'http://evil.test', 'Access-Control-Request-Method': 'GET' } });
    expect(evil.status).toBe(403);
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('never sends secrets, environment values or folder paths', (ctx) => {
    needEngine(ctx);
    expect(replies.length).toBeGreaterThan(30);
    for (const r of replies) {
      const all = r.body + JSON.stringify(r.headers);
      for (const secret of Object.values(FAKE_SECRETS)) expect(all).not.toContain(secret);
      expect(all).not.toMatch(/[A-Za-z]:\\\\|\/Users\/|\/home\//);
      expect(all).not.toContain(JSON.stringify(homedir()).slice(1, -1));
      expect(r.headers['x-ai-collector-live']).toBe('false');
      expect(all).not.toMatch(/"live":\s*true/);
    }
  });

  it('leaves the engine repository unchanged', (ctx) => {
    needEngine(ctx);
    expect(engineSnapshot()).toEqual(before);
  });
});

describe('bridge: outbound guard', () => {
  it('blocks every outgoing route but still lets the bridge listen', () => {
    const script = `
      import net from 'node:net'; import tls from 'node:tls'; import dns from 'node:dns'; import dgram from 'node:dgram';
      import http from 'node:http'; import https from 'node:https'; import cp from 'node:child_process'; import { Worker } from 'node:worker_threads';
      const tries = {
        fetch: () => fetch('https://example.com'), httpRequest: () => http.request('http://example.com'), httpGet: () => http.get('http://example.com'),
        httpsRequest: () => https.request('https://example.com'), httpsGet: () => https.get('https://example.com'),
        netConnect: () => net.connect(80, 'example.com'), netCreateConnection: () => net.createConnection(80, '127.0.0.1'),
        socketConnect: () => new net.Socket().connect(80, '127.0.0.1'), tlsConnect: () => tls.connect(443, 'example.com'),
        dnsLookup: () => dns.lookup('example.com', () => {}), dnsResolve: () => dns.promises.resolve4('example.com'),
        dgram: () => dgram.createSocket('udp4'), spawn: () => cp.spawn('git'), exec: () => cp.exec('git'), execFileSync: () => cp.execFileSync('git'),
        fork: () => cp.fork('x.js'), worker: () => new Worker('x.js'), webSocket: () => new WebSocket('ws://example.com'),
      };
      const out = {};
      for (const [name, fn] of Object.entries(tries)) { try { await fn(); out[name] = 'ALLOWED'; } catch (e) { out[name] = /BLOCKED/.test(String(e?.message)) ? 'blocked' : 'other:' + e?.message; } }
      const s = http.createServer(() => {});
      await new Promise((r) => s.listen(0, '127.0.0.1', r));
      out.listen = s.address().port > 0 ? 'works' : 'failed';
      s.close();
      console.log(JSON.stringify(out));`;
    const out = JSON.parse(execFileSync(process.execPath, ['--import', pathToFileURL(join(BRIDGE, 'no-outbound.mjs')).href, '--input-type=module', '-e', script], { encoding: 'utf8' }));
    const { listen, ...rest } = out;
    expect(listen).toBe('works');
    for (const [name, result] of Object.entries(rest)) expect(result, name).toBe('blocked');
    expect(Object.keys(rest)).toHaveLength(18);
  });

  it('server.mjs loads the guard before anything else', () => {
    const first = readFileSync(join(BRIDGE, 'server.mjs'), 'utf8').split('\n').find((l) => /^import /.test(l));
    expect(first).toBe("import './no-outbound.mjs';");
  });

  it('only the guard mentions network or program modules; only engine-access loads engine code', () => {
    for (const file of readdirSync(BRIDGE).filter((f) => f.endsWith('.mjs'))) {
      const src = readFileSync(join(BRIDGE, file), 'utf8');
      if (file !== 'no-outbound.mjs') {
        expect(src, file).not.toMatch(/node:(child_process|net|tls|dns|dgram|https|worker_threads)['"]/);
        expect(src, file).not.toMatch(/\bfetch\(|WebSocket|process\.env/);
      }
      if (file !== 'engine-access.mjs') expect(src, file).not.toMatch(/AI-Collector['"\/]|import\(/);
    }
  });
});

describe('bridge: engine import allowlist', () => {
  const NETWORK = /['"]node:(child_process|net|tls|dns|dgram|http|https|worker_threads)['"]|['"](child_process|net|tls|dns|dgram|http|https|worker_threads)['"]/;
  const FORBIDDEN = [/^src\/intel\/gateway\.mjs$/, /^engine\/adapters\//, /^engine\/f4\//, /^engine\/isolation\.mjs$/, /^engine\/run\.mjs$/];

  it('the allowlist is exactly what Step 3b needs (3a plus the orchestrator)', () => {
    const src = readFileSync(join(BRIDGE, 'engine-access.mjs'), 'utf8');
    const list = src.match(/ALLOWED_ENGINE_MODULES = Object\.freeze\(\[([\s\S]*?)\]\)/)![1].match(/'[^']+'/g)!.map((s) => s.slice(1, -1));
    expect(list).toEqual(['engine/policy.mjs', 'src/orchestration/registry.mjs', 'src/orchestration/orchestrator.mjs', 'src/intel/research.mjs', 'src/intel/meta-tests.mjs',
      'src/intel/competitors.mjs', 'src/intel/leads.mjs', 'src/intel/recommend.mjs', 'src/intel/report.mjs', 'src/modules/ads/report.js', 'src/modules/ads/metrics.js', 'src/modules/ads/rules.js', 'src/store/store.mjs', 'src/connector/connector.mjs', 'src/connector/mock-provider.mjs']);
    expect(src).toMatch(/if \(!ALLOWED_ENGINE_MODULES\.includes\(rel\)\) throw/);
  });

  it('nothing the allowlist reaches is forbidden, opens the network or starts a program', (ctx) => {
    needEngine(ctx);
    const src = readFileSync(join(BRIDGE, 'engine-access.mjs'), 'utf8');
    const roots = src.match(/ALLOWED_ENGINE_MODULES = Object\.freeze\(\[([\s\S]*?)\]\)/)![1].match(/'[^']+'/g)!.map((s) => s.slice(1, -1));
    const seen = new Set<string>();
    const queue = [...roots];
    while (queue.length) {
      const rel = queue.shift()!;
      if (seen.has(rel)) continue;
      seen.add(rel);
      for (const bad of FORBIDDEN) expect(rel, 'forbidden engine file reached').not.toMatch(bad);
      const code = readFileSync(join(ENGINE, rel), 'utf8');
      expect(code, rel).not.toMatch(NETWORK);
      expect(code, `${rel} uses a dynamic import`).not.toMatch(/\bimport\s*\(/);
      expect(code, rel).not.toMatch(/\brequire\s*\(/);
      for (const m of code.matchAll(/(?:^|\n)\s*(?:import|export)\s[^;]*?from\s*['"]([^'"]+)['"]/g)) {
        const spec = m[1];
        if (spec.startsWith('node:')) continue;
        expect(spec.startsWith('.'), `${rel} imports a package: ${spec}`).toBe(true);
        const next = relative(ENGINE, resolve(dirname(join(ENGINE, rel)), spec)).replace(/\\/g, '/');
        expect(next.startsWith('..'), `${rel} reaches outside the engine`).toBe(false);
        queue.push(next);
      }
    }
    expect(seen.size).toBeGreaterThanOrEqual(8);
  });
});

describe('bridge: start-up', () => {
  it('refuses to start when the engine repository is missing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'aic-bridge-'));
    try {
      mkdirSync(join(dir, 'app', 'bridge'), { recursive: true });
      for (const f of readdirSync(BRIDGE).filter((f) => f.endsWith('.mjs'))) copyFileSync(join(BRIDGE, f), join(dir, 'app', 'bridge', f));
      let code = 0; let err = '';
      try { execFileSync(process.execPath, [join(dir, 'app', 'bridge', 'server.mjs')], { encoding: 'utf8', stdio: 'pipe' }); } catch (e) { code = (e as { status: number }).status; err = String((e as { stderr: string }).stderr); }
      expect(code).toBe(2);
      expect(err).toMatch(/Engine repository missing/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  // Tests never bind the owner's ports (8787 bridge, 8080 page). This runs the real server.mjs with a
  // test-only hook loaded first: the hook records the port and host server.mjs asks for, refuses
  // anything but 8787, and binds a free port chosen by the system instead, on the same host.
  it('npm run bridge asks for 127.0.0.1:8787 only (checked on a free port; 8787 is never bound)', async (ctx) => {
    needEngine(ctx);
    const dir = mkdtempSync(join(tmpdir(), 'aic-bind-'));
    const hook = join(dir, 'free-port-hook.mjs');
    writeFileSync(hook, [
      "import net from 'node:net';",
      'const listen = net.Server.prototype.listen;',
      'net.Server.prototype.listen = function (port, host, ...rest) {',
      "  if (port !== 8787) throw new Error('server.mjs asked for port ' + port + ', expected 8787');",
      "  this.once('listening', () => { const a = this.address(); console.log('ASKED ' + port + ' ' + host + ' BOUND ' + a.port + ' ' + a.address); });",
      '  return listen.call(this, 0, host, ...rest);',
      '};',
    ].join('\n'));
    const child = spawn(process.execPath, ['--import', pathToFileURL(hook).href, join(BRIDGE, 'server.mjs'), '--data', mkdtempSync(join(tmpdir(), 'aic-store-'))], { stdio: ['ignore', 'pipe', 'pipe'] });
    try {
      const out = await new Promise<string>((ok, fail) => {
        let text = '';
        child.stdout!.on('data', (c) => { text += c; if (/ASKED[\s\S]*listening/.test(text)) ok(text); });
        child.stderr!.on('data', (c) => { text += c; });
        child.on('exit', () => fail(new Error(text)));
      });
      const m = out.match(/ASKED (\d+) (\S+) BOUND (\d+) (\S+)/)!;
      expect([m[1], m[2], m[4]]).toEqual(['8787', '127.0.0.1', '127.0.0.1']);
      const port = Number(m[3]);
      expect(port).not.toBe(8787);
      expect(port).not.toBe(8080);
      expect(out).toMatch(/listening on http:\/\/127\.0\.0\.1:8787/); // the message names the real port
      expect((await call(port)).status).toBe(200);
      // Not reachable on the IPv6 loopback.
      await expect(new Promise((ok, fail) => { const r = http.get({ host: '::1', port, path: '/status' }, ok); r.on('error', fail); })).rejects.toThrow();
    } finally { child.kill(); rmSync(dir, { recursive: true, force: true }); }
  }, 30000);
});
