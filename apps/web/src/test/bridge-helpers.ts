// Shared helpers for the bridge tests: start a guarded bridge process, send raw
// HTTP requests (full control of Host, Origin and body), run engine code in a
// separate Node process.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import http from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const APP = resolve(__dirname, '../..');
export const BRIDGE = resolve(APP, 'bridge');
export const ENGINE = resolve(APP, '../..'); // the bridge's fixed engine location
export const ORIGIN = 'http://localhost:8080';
export const FAKE_SECRETS = { ANTHROPIC_API_KEY: 'sk-ant-FAKE-must-not-leak', OPENAI_API_KEY: 'sk-FAKE-must-not-leak', META_ACCESS_TOKEN: 'EAAFAKEmustnotleak' };

export interface Reply { status: number; headers: http.IncomingHttpHeaders; body: string; json: () => any }
export interface CallOptions { method?: string; path?: string; headers?: Record<string, string | undefined>; body?: string | Buffer; autoLength?: boolean }

export function call(port: number, { method = 'GET', path = '/status', headers = {}, body, autoLength = true }: CallOptions = {}): Promise<Reply> {
  const base: Record<string, string> = { Host: `127.0.0.1:${port}`, Origin: ORIGIN, 'X-AI-Collector-Client': 'app' };
  const length = body !== undefined && autoLength ? { 'Content-Length': String(Buffer.byteLength(body)) } : {};
  const all = { ...base, ...length, ...headers } as Record<string, string | undefined>;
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

/** A POST with a JSON body to /validate/<type>. */
export const postJson = (port: number, type: string, value: unknown, headers: Record<string, string | undefined> = {}) =>
  call(port, { method: 'POST', path: `/validate/${type}`, body: JSON.stringify(value), headers: { 'Content-Type': 'application/json', ...headers } });

/** Starts the bridge (outbound guard first) on a free port, in its own process. */
export function startHarness(env: Record<string, string> = {}, existingDataDir?: string): Promise<{ port: number; child: ChildProcess; guarded: boolean; dataDir: string }> {
  const script = `
    const { createBridge } = await import(${JSON.stringify(pathToFileURL(join(BRIDGE, 'app.mjs')).href)});
    const s = await createBridge({ dataDir: process.argv.at(-1) });
    s.listen(0, '127.0.0.1', () => console.log('READY ' + s.address().port + ' ' + (globalThis.__AIC_BRIDGE_OUTBOUND_GUARD__ === true)));`;
  // Every test bridge gets its own temporary data folder: tests never touch the owner's store.
  const dataDir = existingDataDir ?? mkdtempSync(join(tmpdir(), 'aic-store-'));
  const child = spawn(process.execPath, ['--import', pathToFileURL(join(BRIDGE, 'no-outbound.mjs')).href, '--input-type=module', '-e', script, dataDir], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((ok, fail) => {
    let out = '';
    child.stdout!.on('data', (c) => { out += c; const m = out.match(/READY (\d+) (true|false)/); if (m) ok({ port: Number(m[1]), child, guarded: m[2] === 'true', dataDir }); });
    child.stderr!.on('data', (c) => { out += c; });
    child.on('exit', (code) => fail(new Error(`bridge exited ${code}: ${out}`)));
  });
}

/** Runs `body` in a separate Node process that imports engine modules; returns its JSON result. */
export function engine<T>(body: string, input: unknown = null): T {
  const script = `
    const input = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
    const mod = (rel) => import(require('node:url').pathToFileURL(require('node:path').resolve(${JSON.stringify(ENGINE)}, rel)).href);
    (async () => { ${body} })().then((r) => process.stdout.write(JSON.stringify(r)), (e) => { console.error(e); process.exit(1); });`;
  return JSON.parse(execFileSync(process.execPath, ['-e', script], { input: JSON.stringify(input), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })) as T;
}

export const engineSnapshot = () => ({
  policy: execFileSync('git', ['-C', ENGINE, 'hash-object', 'engine/policy.mjs'], { encoding: 'utf8' }).trim(),
  status: execFileSync('git', ['-C', ENGINE, 'status', '--porcelain'], { encoding: 'utf8' }),
  head: execFileSync('git', ['-C', ENGINE, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
});
