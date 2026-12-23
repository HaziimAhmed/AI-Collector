// Connector audit (mock only). Servers start on random free ports; nothing real is called.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { call, startHarness, APP, ENGINE } from './bridge-helpers';
import { enginePresent, needEngine } from './engine-presence';
import { INTEGRATIONS, HONEST_MAX } from '@/core/integrations';
import { parseCsv } from '@/core/csv';
// @ts-expect-error plain JavaScript modules of the bridge
import { ROUTES } from '../../bridge/gate.mjs';
// @ts-expect-error plain JavaScript modules of the bridge
import { createConnectorRoutes } from '../../bridge/connector-routes.mjs';

const walk = (dir: string, out: string[] = []): string[] => {
  for (const name of readdirSync(dir)) {
    if (['node_modules', '.git', 'dist', 'data', '.vite-temp', '.vitest-cache'].includes(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
};

describe('connectors: the bridge route table', () => {
  let port = 0;
  let stop = () => {};
  beforeAll(async () => { if (!enginePresent) return; const h = await startHarness(); port = h.port; stop = () => h.child.kill(); }, 30000);
  afterAll(() => stop());
  const post = (path: string, value: unknown) => call(port, { method: 'POST', path, body: JSON.stringify(value), headers: { 'Content-Type': 'application/json' } });

  it('every route in the table is really served (none is dead), each only with its own method', async (ctx) => {
    needEngine(ctx);
    const rows: string[] = [];
    for (const [path, method] of Object.entries(ROUTES as Record<string, string>)) {
      const r = method === 'GET' ? await call(port, { path }) : await post(path, {});
      // 200 ok, 400/403/423 refusals of an empty body, 503 closed store: all prove the route exists
      expect([200, 400, 403, 423, 503], `${method} ${path} -> ${r.status}`).toContain(r.status);
      rows.push(`${method} ${path} ${r.status}`);
      const other = method === 'GET' ? 'DELETE' : 'GET';
      expect((await call(port, { path, method: other })).status, `${other} ${path}`).toBe(405);
    }
    expect(rows.length).toBe(Object.keys(ROUTES).length);
  });

  it('no route can start a live provider, take a key or change the stage', async (ctx) => {
    needEngine(ctx);
    for (const path of Object.keys(ROUTES as Record<string, string>)) expect(path).not.toMatch(/live|key|token|login|stage|provider|publish|spend/i);
    const status = (await call(port, { path: '/status' })).json();
    expect(status).toMatchObject({ approvedStage: 1, live: false, liveProviders: 0 });
    expect(status.permissions).toEqual({ web: false, spend: false, publish: false, external: false });
    const research = await post('/research', { product: 'a', objective: 'b', market: 'c', geography: 'd' });
    expect([400, 423]).toContain(research.status);
  });
});

describe('connectors: connector routes with a slow or failing engine (stand-in engine, no server)', () => {
  const stand = (complete: () => Promise<unknown>) => ({
    createMockProvider: () => ({}),
    createConnector: ({ approve }: { approve: (s: { hash: string }) => Promise<boolean> }) => ({
      preview: (p: string) => ({ hash: 'a'.repeat(64), prompt: p }),
      request: async (_p: string) => { if ((await approve({ hash: 'a'.repeat(64) })) !== true) { throw Object.assign(new Error('Not approved. Nothing was sent.'), { name: 'IntelError' }); } return complete(); },
      status: () => ({}),
    }),
  });
  const intel = (m: string) => Object.assign(new Error(m), { name: 'IntelError' });

  it('a second call while one is running is refused as busy, and the lock is released afterwards', async () => {
    let release: (v: unknown) => void = () => {};
    const routes = createConnectorRoutes(stand(() => new Promise((r) => { release = r; })));
    const body = { prompt: 'x', approvedHash: 'a'.repeat(64) };
    routes.POST['/connector/preview']({ prompt: 'x' }); // approvals are single-use (bridge integration fix)
    const first = routes.POST['/connector/run'](body);
    await expect(routes.POST['/connector/run'](body)).rejects.toMatchObject({ status: 429, code: 'busy' });
    await new Promise((r) => setTimeout(r, 5));
    release({ ok: 1 });
    await expect(first).resolves.toMatchObject({ engineFunction: 'connector.request' });
    release = () => {};
    routes.POST['/connector/preview']({ prompt: 'x' });
    const third = routes.POST['/connector/run'](body);
    await new Promise((r) => setTimeout(r, 5));
    release({ ok: 2 });
    await expect(third).resolves.toBeTruthy();
  });

  it('an approval is forgotten after the call, even when the call fails', async () => {
    let n = 0;
    const routes = createConnectorRoutes(stand(async () => { n += 1; throw intel('The provider failed: boom'); }));
    const body = { prompt: 'x', approvedHash: 'a'.repeat(64) };
    routes.POST['/connector/preview']({ prompt: 'x' });
    await expect(routes.POST['/connector/run'](body)).rejects.toMatchObject({ status: 400 });
    // the failed run used the approval up
    await expect(routes.POST['/connector/run'](body)).rejects.toMatchObject({ status: 403, code: 'not-approved' });
    // a later call with a different hash is not approved by the earlier one
    await expect(routes.POST['/connector/run']({ prompt: 'x', approvedHash: 'b'.repeat(64) })).rejects.toMatchObject({ status: 403, code: 'not-approved' });
    expect(n).toBe(1);
  });

  it('cap refusals are 429, other engine refusals 400, unexpected errors are not swallowed, and personal data is masked', async () => {
    const cap = createConnectorRoutes(stand(async () => { throw intel('The per-day cap of $2 would be passed. Nothing was sent.'); }));
    cap.POST['/connector/preview']({ prompt: 'x' });
    await expect(cap.POST['/connector/run']({ prompt: 'x', approvedHash: 'a'.repeat(64) })).rejects.toMatchObject({ status: 429, code: 'cap-reached' });
    const leak = createConnectorRoutes(stand(async () => { throw intel('The provider failed: contact a@b.org +20 100 123 4567'); }));
    leak.POST['/connector/preview']({ prompt: 'x' });
    const error = await leak.POST['/connector/run']({ prompt: 'x', approvedHash: 'a'.repeat(64) }).catch((e: Error) => e);
    expect(String((error as Error).message)).not.toMatch(/a@b\.org|123 4567/);
    const crash = createConnectorRoutes(stand(async () => { throw new TypeError('bug'); }));
    crash.POST['/connector/preview']({ prompt: 'x' });
    await expect(crash.POST['/connector/run']({ prompt: 'x', approvedHash: 'a'.repeat(64) })).rejects.toBeInstanceOf(TypeError);
  });
});

describe('connectors: the integrations catalogue is honest', () => {
  it('nothing is Connected, Tested or Operational; cloud services need a backend that does not exist', () => {
    expect(INTEGRATIONS.length).toBeGreaterThan(20);
    for (const i of INTEGRATIONS) {
      expect(HONEST_MAX, `${i.id}: ${i.status}`).toContain(i.status);
      if (i.kind === 'cloud-service' && !/no app access/i.test(i.minimumAccess.join(' '))) expect(i.dependsOn, i.id).toContain('backend');
    }
    const byStatus = Object.fromEntries([...new Set(INTEGRATIONS.map((i) => i.status))].map((s) => [s, INTEGRATIONS.filter((i) => i.status === s).length]));
    expect(Object.keys(byStatus).every((s) => (HONEST_MAX as string[]).includes(s))).toBe(true);
  });
});

describe('connectors: no secret anywhere in the code, tests or docs', () => {
  const SECRET = /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}|\bAKIA[0-9A-Z]{16}\b|\bghp_[A-Za-z0-9]{30,}|\bAIza[0-9A-Za-z_-]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+[A-Za-z0-9._~+/=-]{24,}|\bEAA[A-Za-z0-9]{30,}/g;
  const INVENTED = /FAKE|INVENTED|dummy|example|placeholder|must-not-leak|EXAMPLE|0000|xxxx|test/i;
  it('the whole repository holds only invented key-shaped text', () => {
    const files = walk(resolve(APP, '../..')).filter((f) => /\.(m?[jt]sx?|json|md|ya?ml|txt)$/.test(f));
    expect(files.length).toBeGreaterThan(200);
    const found: string[] = [];
    for (const f of files) {
      const text = readFileSync(f, 'utf8');
      for (const m of text.matchAll(SECRET)) if (!INVENTED.test(m[0])) found.push(`${f}: ${m[0].slice(0, 12)}...`);
    }
    expect(found).toEqual([]);
  });
  it('no source file reads a key from the environment or stores one (outside the guarded F4 adapter)', () => {
    const files = [...walk(join(APP, 'src')), ...walk(join(APP, 'bridge'))].filter((f) => /\.(m?[jt]sx?)$/.test(f) && !/[\\/]test[\\/]/.test(f));
    for (const f of files) {
      const text = readFileSync(f, 'utf8');
      expect(text, f).not.toMatch(/process\.env\.[A-Z_]*(KEY|TOKEN|SECRET)|localStorage\.setItem\(\s*['"`][^'"`]*(api|secret|token|password)/i);
    }
    expect(ENGINE.length).toBeGreaterThan(0);
  });
});

describe('connectors: file and CSV import edge cases', () => {
  it('parseCsv stops at the row limit, survives an unterminated quote and mixed line endings', () => {
    expect(parseCsv('a,b\r\n1,2\n3,4\r5,6')).toEqual([['a', 'b'], ['1', '2'], ['3', '4'], ['5', '6']]);
    expect(parseCsv('a,b\n"1,2\n3,4').length).toBe(2);
    expect(parseCsv(Array.from({ length: 50 }, (_, i) => `r${i},x`).join('\n'), 10).length).toBe(10);
    expect(parseCsv('')).toEqual([]);
    expect(parseCsv('\n\n,,\n')).toEqual([]);
  });
  it('a 5 MB text is read in reasonable time', () => {
    const big = Array.from({ length: 100000 }, (_, i) => `row${i},value${i},${i}`).join('\n');
    const t = Date.now();
    expect(parseCsv(big, 20000).length).toBe(20000);
    expect(Date.now() - t).toBeLessThan(3000);
  });
});
