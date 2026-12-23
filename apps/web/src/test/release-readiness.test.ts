// Release-readiness checks on the merged version (QA). Invented data only, free ports only.
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { SAMPLES } from '@/api/engine-samples';
import { call, startHarness } from './bridge-helpers';
import { enginePresent, needEngine } from './engine-presence';

vi.setConfig({ testTimeout: 120000 });
const dirs: string[] = [];
const kids: Array<{ kill: () => void }> = [];
afterAll(() => { for (const k of kids) k.kill(); for (const d of dirs) { try { rmSync(d, { recursive: true, force: true }); } catch { /* temp */ } } });
const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'aic-rel-')); dirs.push(d); return d; };
async function boot(dataDir?: string) {
  const h = await startHarness({}, dataDir);
  kids.push(h.child);
  const post = (path: string, value: unknown) => call(h.port, { method: 'POST', path, body: JSON.stringify(value), headers: { 'Content-Type': 'application/json' } });
  const get = (path: string) => call(h.port, { path });
  return { ...h, post, get, stop: () => new Promise<void>((ok) => { h.child.once('exit', () => ok()); h.child.kill(); }) };
}

describe.skipIf(!enginePresent)('release readiness (merged)', () => {
  it('start-up: a data folder that does not exist yet is created; a data "folder" that is really a file keeps the store closed but the bridge alive', async (ctx) => {
    needEngine(ctx);
    const base = tmp();
    const fresh = await boot(join(base, 'new', 'deeper'));
    expect((await fresh.get('/store/status')).json()).toMatchObject({ available: true, schemaVersion: 2, integrity: true });
    expect(readdirSync(join(base, 'new', 'deeper'))).toContain('collector.db');
    const asFile = join(base, 'iamafile');
    writeFileSync(asFile, 'x');
    const b = await boot(asFile);
    const st = (await b.get('/store/status')).json();
    expect(st.available).toBe(false);
    expect(JSON.stringify(st)).not.toContain(base);
    expect((await b.get('/status')).status).toBe(200);
  });

  it('recovery (fixed): when the store is closed (damaged file), a verified backup can still be listed and restored; the damaged file is kept', async (ctx) => {
    needEngine(ctx);
    const good = tmp();
    const a = await boot(good);
    await a.post('/projects/create', { name: 'Invented project kept in a backup' });
    const backup = (await a.post('/store/backup', {})).json().backup.file;
    await a.stop();
    const dir = tmp();
    mkdirSync(join(dir, 'backups'));
    copyFileSync(join(good, 'backups', backup), join(dir, 'backups', backup));
    writeFileSync(join(dir, 'collector.db'), 'this is not a database');
    const b = await boot(dir);
    expect((await b.get('/store/status')).json().available).toBe(false);
    expect((await b.get('/projects')).status).toBe(503);
    const list = await b.get('/store/backups');
    expect(list.status).toBe(200);
    expect(list.json().backups.map((x: { file: string }) => x.file)).toContain(backup);
    expect((await b.post('/store/restore', { file: 'collector-2001-01-01T00-00-00-000Z.db' })).status).toBe(400); // only listed backups
    const r = await b.post('/store/restore', { file: backup });
    expect(r.status).toBe(200);
    expect(r.json().restored).toMatchObject({ file: backup, whileClosed: true });
    expect((await b.get('/store/status')).json()).toMatchObject({ available: true, integrity: true, audit: { ok: true } });
    expect((await b.get('/projects')).json().projects.map((p: { name: string }) => p.name)).toContain('Invented project kept in a backup');
    const audit = (await b.get('/audit')).json().records;
    expect(audit.some((x: { action: string; detail: { whileClosed?: boolean } }) => x.action === 'store.restore' && x.detail.whileClosed === true)).toBe(true);
    // the damaged file was kept, unopened, as the safety copy
    const safety = r.json().restored.safetyCopy;
    expect(readdirSync(join(dir, 'backups'))).toContain(safety);
    // a damaged backup is still refused, and the store stays as it was
    writeFileSync(join(dir, 'backups', 'collector-2002-02-02T00-00-00-000Z.db'), 'not a database either');
    expect((await b.post('/store/restore', { file: 'collector-2002-02-02T00-00-00-000Z.db' })).status).toBe(400);
    expect((await b.get('/store/status')).json().available).toBe(true);
  });

  it('empty database file: refused (store closed) when backups exist; opened with a warning when there are none', async (ctx) => {
    needEngine(ctx);
    const good = tmp();
    const a = await boot(good);
    const backup = (await a.post('/store/backup', {})).json().backup.file;
    await a.stop();
    const withBackups = tmp();
    mkdirSync(join(withBackups, 'backups'));
    copyFileSync(join(good, 'backups', backup), join(withBackups, 'backups', backup));
    writeFileSync(join(withBackups, 'collector.db'), '');
    const b = await boot(withBackups);
    const st = (await b.get('/store/status')).json();
    expect(st).toMatchObject({ available: false });
    expect(st.reason).toMatch(/empty \(0 bytes\) although backups exist/);
    expect((await b.post('/store/restore', { file: backup })).status).toBe(200);
    const none = tmp();
    writeFileSync(join(none, 'collector.db'), '');
    const c = await boot(none);
    const st2 = (await c.get('/store/status')).json();
    expect(st2).toMatchObject({ available: true });
    expect(st2.warning).toMatch(/empty \(0 bytes\)/);
  });

  it('schema guard (fixed): a store written by a NEWER schema is refused and stays closed', async (ctx) => {
    needEngine(ctx);
    const dir = tmp();
    const a = await boot(dir);
    await a.post('/projects/create', { name: 'Invented before downgrade' });
    await a.stop();
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(join(dir, 'collector.db'));
    db.exec("UPDATE meta SET value = '99' WHERE key = 'schema_version'");
    db.close();
    const b = await boot(dir);
    const st = (await b.get('/store/status')).json();
    expect(st).toMatchObject({ available: false });
    expect(st.reason).toMatch(/newer version \(schema 99\)/);
  });

  it('connector (fixed): a previewed hash approves ONE run of that exact text; a replay is refused; another text uses nothing up', async (ctx) => {
    needEngine(ctx);
    const b = await boot();
    const prompt = 'Write one short caption for an invented course.';
    const hash = (await b.post('/connector/preview', { prompt })).json().result.hash;
    const wrong = await b.post('/connector/run', { prompt: `${prompt} More.`, approvedHash: hash });
    expect(wrong.status).toBe(403);
    expect((await b.post('/connector/run', { prompt, approvedHash: hash })).status).toBe(200); // not used up by the wrong text
    const replay = await b.post('/connector/run', { prompt, approvedHash: hash });
    expect(replay.status).toBe(403);
    expect(replay.json().error.code).toBe('not-approved');
    const fresh = (await b.post('/connector/preview', { prompt })).json().result.hash;
    expect((await b.post('/connector/run', { prompt, approvedHash: fresh })).status).toBe(200);
  });

  it('connector (fixed): the per-day cap stops a loop, nothing is live, and the book is saved, so the cap still holds after a restart', async (ctx) => {
    needEngine(ctx);
    const dir = tmp();
    const b = await boot(dir);
    const prompt = 'Write one short caption for an invented course. '.slice(0, 40).repeat(95); // about 3,800 letters, the most a prompt may hold
    let capped = 0;
    for (let i = 0; i < 1500 && !capped; i += 1) {
      const hash = (await b.post('/connector/preview', { prompt })).json().result.hash; // one approval per run
      const r = await b.post('/connector/run', { prompt, approvedHash: hash });
      if (r.status === 429) capped = i + 1;
      else expect(r.status).toBe(200);
    }
    expect(capped).toBeGreaterThan(0);
    const s = (await b.get('/connector/status')).json();
    expect(s.result.spentTodayUsd).toBeLessThanOrEqual(s.result.caps.perDayUsd);
    expect(s).toMatchObject({ live: false, result: { keyHeld: false, live: false, simulated: true } });
    await b.stop();
    const again = await boot(dir);
    expect((await again.get('/connector/status')).json().result.spentTodayUsd).toBe(s.result.spentTodayUsd);
    const hash = (await again.post('/connector/preview', { prompt })).json().result.hash;
    expect((await again.post('/connector/run', { prompt, approvedHash: hash })).status).toBe(429); // still capped after the restart
  });

  it('connector: no way to pick a provider, send a key or go live from the bridge', async (ctx) => {
    needEngine(ctx);
    const b = await boot();
    for (const extra of [{ provider: 'anthropic' }, { key: 'sk-INVENTED-test-key-123456' }, { live: true }, { endpoint: 'https://example.test' }, { caps: { perDayUsd: 99 } }]) {
      expect((await b.post('/connector/preview', { prompt: 'x', ...extra })).status).toBe(400);
      expect((await b.post('/connector/run', { prompt: 'x', approvedHash: 'a'.repeat(64), ...extra })).status).toBe(400);
    }
    expect((await b.get('/status')).json()).toMatchObject({ approvedStage: 1, liveProviders: 0, live: false });
  });

  it('cross-feature: projects, archive, results, approvals, connector, analysis, backup and restore together keep one valid audit chain', async (ctx) => {
    needEngine(ctx);
    const b = await boot();
    const mk = async (name: string) => (await b.post('/projects/create', { name })).json().project;
    const a = await mk('Invented project A');
    const c = await mk('Invented project B');
    expect((await b.post('/projects/items/save', { projectId: a.id, title: 'Leads', result: SAMPLES.leadQuality.data })).status).toBe(200);
    expect((await b.post('/approvals/record', { projectId: a.id, action: 'recommendation.stop', text: 'STOP invented', decision: 'approve' })).status).toBe(200);
    const hash = (await b.post('/connector/preview', { prompt: 'One caption.' })).json().result.hash;
    const mix = await Promise.all([
      b.post('/connector/run', { prompt: 'One caption.', approvedHash: hash }),
      b.post('/orchestrator/simulate', { task: 'campaign-performance' }),
      b.post('/projects/archive', { projectId: c.id }),
      b.post('/store/backup', {}),
      b.get('/audit'),
    ]);
    expect(mix.every((r) => r.status < 500)).toBe(true);
    // archived project is read-only; the other one still works
    expect((await b.post('/projects/items/save', { projectId: c.id, title: 'x', result: SAMPLES.leadQuality.data })).status).toBe(400);
    expect((await b.post('/projects/items/save', { projectId: a.id, title: 'More', result: SAMPLES.leadQuality.data })).status).toBe(200);
    const backups = (await b.get('/store/backups')).json().backups;
    expect(backups.length).toBeGreaterThan(0);
    expect((await b.post('/store/restore', { file: backups[0].file })).status).toBe(200);
    const st = (await b.get('/store/status')).json();
    expect(st).toMatchObject({ available: true, integrity: true });
    expect(st.audit.ok).toBe(true);
    expect((await b.get('/status')).json()).toMatchObject({ approvedStage: 1, live: false });
  });
});
