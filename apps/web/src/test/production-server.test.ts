// Production-like serving of the BUILT app: security headers, CSP with the inline script's
// hash, client routes, caching, path tricks refused, reserved ports refused. Random port.
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript module without types
import { RESERVED_PORTS, createStaticServer, inlineScriptHashes } from '../../deploy/static-server.mjs';

const INLINE = "\n      console.log('x');\n    ";
const dir = mkdtempSync(join(tmpdir(), 'aic-dist-'));
let server: import('node:http').Server;
let port = 0;

function get(path: string, method = 'GET'): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }> {
  return new Promise((ok, fail) => {
    // Raw path on purpose, so "../" reaches the server as typed.
    const req = request({ host: '127.0.0.1', port, path, method }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => ok({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', fail);
    req.end();
  });
}

beforeAll(async () => {
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), `<!doctype html><html><head><script>${INLINE}</script><script type="module" src="/assets/app-1.js"></script></head><body>APP</body></html>`);
  writeFileSync(join(dir, 'assets', 'app-1.js'), 'console.log(1)');
  writeFileSync(join(dir, 'sw.js'), '// sw');
  writeFileSync(join(dir, '..', 'aic-secret.txt'), 'SECRET'); // outside the served folder
  server = createStaticServer({ dir });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => { server?.close(); rmSync(dir, { recursive: true, force: true }); rmSync(join(dir, '..', 'aic-secret.txt'), { force: true }); });

describe('production static server', () => {
  it('sends the security headers, with the inline script allowed by its hash only', async () => {
    const r = await get('/');
    expect(r.status).toBe(200);
    expect(r.body).toContain('APP');
    const csp = String(r.headers['content-security-policy']);
    const hash = `'sha256-${createHash('sha256').update(INLINE, 'utf8').digest('base64')}'`;
    expect(csp).toContain(`script-src 'self' ${hash}`);
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain('connect-src \'self\' http://127.0.0.1:8787');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-frame-options']).toBe('DENY');
    expect(r.headers['referrer-policy']).toBe('no-referrer');
    expect(r.headers['strict-transport-security']).toBeUndefined(); // only behind HTTPS, with --hsts
    expect(inlineScriptHashes(r.body)).toEqual([hash]);
  });

  it('client routes get the app; a missing file is a real 404; hashed assets cache, the page does not', async () => {
    expect((await get('/campaigns')).body).toContain('APP');
    expect((await get('/history/abc')).status).toBe(200);
    expect((await get('/missing.js')).status).toBe(404);
    expect((await get('/assets/app-1.js')).headers['cache-control']).toContain('immutable');
    expect((await get('/sw.js')).headers['cache-control']).toBe('no-cache');
    expect((await get('/')).headers['cache-control']).toBe('no-cache');
  });

  it('refuses path tricks and other methods', async () => {
    for (const p of ['/../aic-secret.txt', '/%2e%2e/aic-secret.txt', '/assets/..%2f..%2faic-secret.txt', '/a%00b']) {
      const r = await get(p);
      expect(r.status, p).toBe(400);
      expect(r.body).not.toContain('SECRET');
    }
    expect((await get('/', 'POST')).status).toBe(405);
    expect((await get('/', 'HEAD')).status).toBe(200);
  });

  it('never runs on the owner\'s ports', () => {
    expect(RESERVED_PORTS).toEqual([8080, 8787]);
  });

  it('serves the real build when there is one', () => {
    const dist = join(__dirname, '../../dist');
    if (!existsSync(join(dist, 'index.html'))) return;
    expect(() => createStaticServer({ dir: dist }).close()).not.toThrow();
  });
});
