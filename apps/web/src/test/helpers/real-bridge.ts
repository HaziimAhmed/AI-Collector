// Helpers for the "real" tests: a real bridge child process on a free port, real data folders
// in the system temp folder, real HTTP. Never the owner's data folder, never port 8080 or 8787.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { call, APP, type Reply } from '../bridge-helpers';

export const CHILD_SCRIPT = join(APP, 'scripts', 'real-bridge-child.mjs');
const FORBIDDEN_PORTS = [8080, 8787];

export interface Child { port: number; pid: number; dataDir: string; proc: ChildProcess; output: () => string; exited: Promise<number | null> }

const started: Child[] = [];
const folders: string[] = [];

/** A fresh, empty data folder in the temp folder. */
export function freshDataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'aic-real-'));
  folders.push(dir);
  return dir;
}

/** Opens a server on port 0, reads the port, closes it. Never returns 8080 or 8787. */
export async function freePort(): Promise<number> {
  for (let i = 0; i < 20; i += 1) {
    const port = await new Promise<number>((ok, fail) => {
      const s = net.createServer();
      s.on('error', fail);
      s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => ok(p)); });
    });
    if (!FORBIDDEN_PORTS.includes(port)) return port;
  }
  throw new Error('no free port found');
}

/** Starts the bridge child process on a free port and waits for its READY line. */
export async function startChild(dataDir: string, env: Record<string, string> = {}): Promise<Child> {
  const port = await freePort();
  const proc = spawn(process.execPath, [CHILD_SCRIPT, '--data', dataDir, '--port', String(port)], {
    env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let out = '';
  const exited = new Promise<number | null>((ok) => proc.on('exit', (code) => ok(code)));
  const child: Child = { port, pid: proc.pid!, dataDir, proc, output: () => out, exited };
  started.push(child);
  await new Promise<void>((ok, fail) => {
    const timer = setTimeout(() => fail(new Error(`child did not become ready: ${out}`)), 30000);
    proc.stdout!.on('data', (c) => { out += c; if (out.includes(`READY ${port}`)) { clearTimeout(timer); ok(); } });
    proc.stderr!.on('data', (c) => { out += c; });
    proc.on('exit', (code) => { clearTimeout(timer); fail(new Error(`child exited ${code}: ${out}`)); });
  });
  return child;
}

/** Hard kill (no clean shutdown, no chance to save anything): only this child's own process. */
export async function hardKill(child: Child): Promise<void> {
  if (child.proc.exitCode === null && child.proc.signalCode === null) child.proc.kill('SIGKILL');
  await child.exited;
}

/** Kills every child this test file started and removes its temp folders. */
export async function cleanup(): Promise<void> {
  for (const c of started.splice(0)) await hardKill(c).catch(() => {});
  for (const d of folders.splice(0)) { try { rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* left in temp */ } }
}

export const post = (port: number, path: string, value: unknown): Promise<Reply> =>
  call(port, { method: 'POST', path, body: JSON.stringify(value), headers: { 'Content-Type': 'application/json' } });
export const get = (port: number, path: string): Promise<Reply> => call(port, { path });

export const spent = async (port: number): Promise<number | null> => (await get(port, '/connector/status')).json().result.spentTodayUsd;

/** preview -> approve (its hash) -> run, exactly as the app does. */
export async function previewAndRun(port: number, prompt: string): Promise<{ preview: any; run: Reply }> {
  const preview = (await post(port, '/connector/preview', { prompt })).json().result;
  const run = await post(port, '/connector/run', { prompt, approvedHash: preview.hash });
  return { preview, run };
}

/** Waits until `check` is true (polling), or fails after `ms`. */
export async function waitFor(check: () => Promise<boolean>, ms = 15000, step = 25): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await check()) return; await new Promise((r) => setTimeout(r, step)); }
  throw new Error('waitFor timed out');
}
