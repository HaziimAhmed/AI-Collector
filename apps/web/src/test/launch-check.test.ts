// The launch check (scripts/launch-check.mjs): it must say, in plain words, when a port is taken.
// Tests use free ports chosen by the operating system. They never bind or probe 8080 or 8787.
import { spawnSync } from 'node:child_process';
import net from 'node:net';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script without types
import { DEFAULT_PORTS, checkPorts, describe as describeResults, tryListen } from '../../scripts/launch-check.mjs';

const APP = resolve(__dirname, '../..');
const open: net.Server[] = [];
afterEach(() => { for (const s of open.splice(0)) s.close(); });

const occupy = (host = '127.0.0.1') => new Promise<number>((ok, fail) => {
  const s = net.createServer();
  s.once('error', fail);
  s.listen(0, host, () => { open.push(s); ok((s.address() as net.AddressInfo).port); });
});
const freePort = async () => { const s = net.createServer(); await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok)); const p = (s.address() as net.AddressInfo).port; await new Promise((ok) => s.close(ok)); return p; };

describe('launch check', () => {
  it('watches exactly the two ports the app needs, and says what each is for', () => {
    expect(DEFAULT_PORTS.map((p: { port: number }) => p.port)).toEqual([8080, 8787]);
    expect(DEFAULT_PORTS[0].hosts).toContain('::1'); // Vite listens on "localhost", which is often IPv6
  });

  it('a taken port is reported as taken, a free one as free', async () => {
    const taken = await occupy();
    const free = await freePort();
    expect(await tryListen(taken, '127.0.0.1')).toBe(false);
    expect(await tryListen(free, '127.0.0.1')).toBe(true);
  });

  it('checking does not keep the port: it is free again afterwards, and the other program is not disturbed', async () => {
    const free = await freePort();
    expect(await tryListen(free, '127.0.0.1')).toBe(true);
    expect(await tryListen(free, '127.0.0.1')).toBe(true);
    const taken = await occupy();
    const holder = open[0];
    await tryListen(taken, '127.0.0.1');
    expect(holder.listening).toBe(true);
  });

  it('an address the computer does not have counts as free, not as a failure', async () => {
    expect(await tryListen(await freePort(), '203.0.113.9')).toBe(true); // not a local address
  });

  it('reports the page port taken on IPv6 only (the case Vite hits)', async (ctx) => {
    let port = 0;
    try { port = await occupy('::1'); } catch { return ctx.skip(); } // this computer has no IPv6 loopback
    const [r] = await checkPorts([{ port, name: 'the app page', hosts: ['127.0.0.1', '::1'] }]);
    expect(r.free).toBe(false);
  });

  it('the plain-words report names the port and what cannot start, and gives NOT READY', async () => {
    const p1 = await occupy();
    const p2 = await freePort();
    const lines = describeResults(await checkPorts([
      { port: p1, name: 'the app page', hosts: ['127.0.0.1'], fix: 'Close the other program.' },
      { port: p2, name: 'the engine bridge', hosts: ['127.0.0.1'] },
    ]));
    expect(lines[0]).toBe(`TAKEN  port ${p1} is already in use, so the app page cannot start there. Close the other program.`);
    expect(lines[1]).toBe(`OK     port ${p2} is free for the engine bridge.`);
    expect(lines.at(-1)).toMatch(/^NOT READY/);
  });

  it('the command exits 1 and names the port when one is taken, and 0 when both are free', async () => {
    const taken = await occupy();
    const free = await freePort();
    const run = (ports: string) => spawnSync(process.execPath, [join(APP, 'scripts/launch-check.mjs')], { encoding: 'utf8', env: { ...process.env, AIC_LAUNCH_PORTS: ports } });
    const bad = run(`${taken}:page,${free}:bridge`);
    expect(bad.status).toBe(1);
    expect(bad.stdout).toContain(`TAKEN  port ${taken}`);
    expect(bad.stdout).toContain('NOT READY');
    const good = run(`${free}:page`);
    expect(good.status).toBe(0);
    expect(good.stdout).toContain('READY: both ports are free.');
  });

  it('the page port is fixed: the bridge allows only localhost:8080, so Vite must not quietly move to another port', async () => {
    const { readFileSync } = await import('node:fs');
    const gate = readFileSync(join(APP, 'bridge/gate.mjs'), 'utf8');
    const vite = readFileSync(join(APP, 'vite.config.ts'), 'utf8');
    expect(gate).toContain("http://localhost:8080");
    // Fixed (qa D4): Vite refuses to start instead of moving to 8081, for the dev server and the preview.
    expect(vite.match(/strictPort\s*:\s*true/g)?.length).toBe(2);
    // Only "npm run dev" asks for 8080; the config itself sets no port, so no other Vite start defaults to 8080.
    expect(vite).not.toMatch(/port\s*:\s*8080/);
    const pkg = JSON.parse(readFileSync(join(APP, 'package.json'), 'utf8'));
    expect(pkg.scripts.dev).toBe('vite --port 8080');
  });

  it('no test or test script binds, calls or probes the owner ports 8080 or 8787', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const fixed = /\.listen\(\s*(8080|8787)\b|\blisten\(\{\s*port:\s*(8080|8787)\b|\bcall\(\s*(8080|8787)\b|\b(host|port):\s*[^,}]*,\s*port:\s*(8080|8787)\b|\{\s*port:\s*(8080|8787)\b/;
    const files = [
      ...readdirSync(join(APP, 'src/test')).filter((f) => /\.(ts|tsx|mjs)$/.test(f) && f !== 'launch-check.test.ts').map((f) => join(APP, 'src/test', f)),
      ...readdirSync(join(APP, 'contract')).map((f) => join(APP, 'contract', f)),
    ];
    for (const file of files) {
      const code = readFileSync(file, 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
      expect(code, file).not.toMatch(fixed);
    }
  });
});
