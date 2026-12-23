// QA gap tests for the bridge: a damaged store at start-up, restart persistence, and the
// store/analysis routes' refusal paths. Invented data only; every bridge uses its own temp folder.
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { SAMPLES } from '@/api/engine-samples';
import { call, engine, startHarness } from './bridge-helpers';
import { enginePresent, needEngine } from './engine-presence';

vi.setConfig({ testTimeout: 30000 });
const dirs: string[] = [];
const kids: Array<{ kill: () => void }> = [];
afterAll(() => { for (const k of kids) k.kill(); for (const d of dirs) { try { rmSync(d, { recursive: true, force: true }); } catch { /* temp */ } } });

const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'aic-gap-')); dirs.push(d); return d; };
async function boot(dataDir?: string) {
  const h = await startHarness({}, dataDir);
  kids.push(h.child);
  const post = (path: string, value: unknown) => call(h.port, { method: 'POST', path, body: JSON.stringify(value), headers: { 'Content-Type': 'application/json' } });
  const get = (path: string) => call(h.port, { path });
  return { ...h, post, get, stop: () => new Promise<void>((ok) => { h.child.once('exit', () => ok()); h.child.kill(); }) };
}

describe.skipIf(!enginePresent)('bridge gaps', () => {
  it('data survives a bridge restart: project, saved result, approval and a verifying audit chain', async (ctx) => {
    needEngine(ctx);
    const dir = tmp();
    const a = await boot(dir);
    const p = (await a.post('/projects/create', { name: 'Invented restart project' })).json().project;
    await a.post('/projects/items/save', { projectId: p.id, title: 'Kept result', result: SAMPLES.leadQuality.data });
    await a.post('/approvals/record', { projectId: p.id, action: 'recommendation.stop', text: 'STOP invented', decision: 'approve' });
    await a.stop();
    const b = await boot(dir);
    expect((await b.get('/projects')).json().projects.map((x: { id: string }) => x.id)).toContain(p.id);
    expect((await b.post('/projects/items', { projectId: p.id })).json().items).toHaveLength(1);
    expect((await b.post('/approvals/list', { projectId: p.id })).json().approvals).toHaveLength(1);
    const st = (await b.get('/store/status')).json();
    expect(st).toMatchObject({ available: true, integrity: true });
    expect(st.audit.ok).toBe(true);
    expect(st.audit.rows).toBeGreaterThanOrEqual(3);
  });

  it('a tampered audit file keeps the store closed (503, with the reason), while status and analysis still work', async (ctx) => {
    needEngine(ctx);
    const dir = tmp();
    const a = await boot(dir);
    await a.post('/projects/create', { name: 'Invented tamper project' });
    await a.stop();
    engine(`
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(require('node:path').join(input.dir, 'collector.db'));
      db.exec('DROP TRIGGER audit_no_update');
      db.exec("UPDATE audit SET actor = 'intruder' WHERE seq = 1");
      db.close(); return true;`, { dir });
    const b = await boot(dir);
    const st = (await b.get('/store/status')).json();
    expect(st.available).toBe(false);
    expect(st.reason).toMatch(/audit chain is broken at record 1/);
    for (const r of [await b.get('/projects'), await b.get('/audit'), await b.post('/projects/create', { name: 'x' })]) {
      expect(r.status).toBe(503);
      expect(r.json().error.code).toBe('store-unavailable');
    }
    expect((await b.post('/store/backup', {})).status).toBe(503);
    expect((await b.get('/status')).status).toBe(200); // the rest of the bridge is not taken down
    expect((await b.post('/orchestrator/simulate', { task: 'campaign-performance' })).status).toBeLessThan(500);
    expect(b.child.exitCode).toBeNull();
  });

  it('a damaged (not-a-database) file also keeps the store closed without leaking its path', async (ctx) => {
    needEngine(ctx);
    const dir = tmp();
    const { writeFileSync } = await import('node:fs');
    writeFileSync(join(dir, 'collector.db'), 'this is not a database');
    const b = await boot(dir);
    const st = (await b.get('/store/status')).json();
    expect(st.available).toBe(false);
    expect(JSON.stringify(st)).not.toContain(dir);
    expect((await b.get('/projects')).status).toBe(503);
  });

  it('backup refuses unknown fields, writes one file per call, and the backup opens as a clean copy', async (ctx) => {
    needEngine(ctx);
    const dir = tmp();
    const b = await boot(dir);
    expect((await b.post('/store/backup', { folder: 'C:/elsewhere' })).status).toBe(400);
    expect(() => readdirSync(join(dir, 'backups'))).toThrow(); // the refused call wrote nothing
    const one = (await b.post('/store/backup', {})).json().backup.file;
    await new Promise((ok) => setTimeout(ok, 5));
    const two = (await b.post('/store/backup', {})).json().backup.file;
    expect(one).not.toBe(two);
    expect(readdirSync(join(dir, 'backups')).sort()).toEqual([one, two].sort());
    const ok = engine(`
      const { openChecked } = await mod('src/store/store.mjs');
      const s = openChecked(require('node:path').join(input.dir, 'backups', input.file));
      const r = s.verifyAudit(); s.close(); return r;`, { dir, file: one });
    expect((ok as { ok: boolean }).ok).toBe(true);
  });

  it('approvals: limits must be an object, text at most 2000 letters, unknown project refused, a global approval works', async (ctx) => {
    needEngine(ctx);
    const b = await boot();
    const p = (await b.post('/projects/create', { name: 'Invented approvals gaps' })).json().project;
    const base = { projectId: p.id, action: 'recommendation.keep', text: 'KEEP invented', decision: 'approve' };
    expect((await b.post('/approvals/record', { ...base, limits: [1] })).status).toBe(400);
    expect((await b.post('/approvals/record', { ...base, limits: null })).status).toBe(400);
    expect((await b.post('/approvals/record', { ...base, text: 'x'.repeat(2001) })).status).toBe(400);
    expect((await b.post('/approvals/record', { ...base, text: '   ' })).status).toBe(400);
    expect((await b.post('/approvals/record', { ...base, projectId: '00000000-0000-0000-0000-000000000000' })).status).toBe(400);
    expect((await b.post('/approvals/record', { ...base, extra: true })).status).toBe(400);
    expect((await b.post('/approvals/list', { projectId: '00000000-0000-0000-0000-000000000000' })).status).toBeLessThan(500);
    const global = await b.post('/approvals/record', { action: 'recommendation.keep', text: 'KEEP global', decision: 'refuse' });
    expect(global.status).toBe(200);
    expect((await b.post('/approvals/list', {})).json().approvals).toHaveLength(1);
    expect((await b.post('/approvals/list', { projectId: p.id })).json().approvals).toHaveLength(0);
  });

  it('projects: a blank, over-long or non-text name is refused, and a 120-letter name is accepted', async (ctx) => {
    needEngine(ctx);
    const b = await boot();
    for (const name of ['', '   ', 'x'.repeat(121), 5, null, ['a']]) expect((await b.post('/projects/create', { name })).status).toBe(400);
    expect((await b.post('/projects/create', { name: 'y'.repeat(120) })).status).toBe(200);
    expect((await b.post('/projects/create', {})).status).toBe(400);
  });

  it('saving: a title over 200 letters, a missing title and a title with an e-mail are refused', async (ctx) => {
    needEngine(ctx);
    const b = await boot();
    const p = (await b.post('/projects/create', { name: 'Invented save gaps' })).json().project;
    const result = SAMPLES.leadQuality.data;
    for (const title of ['t'.repeat(201), '', undefined, 'mail me at a@b.org']) {
      expect((await b.post('/projects/items/save', { projectId: p.id, title, result })).status).toBe(400);
    }
    expect((await b.post('/projects/items', { projectId: p.id })).json().items).toEqual([]);
  });

  it('simulate refuses an unknown task and unknown fields, and lists the allowed tasks', async (ctx) => {
    needEngine(ctx);
    const b = await boot();
    const bad = await b.post('/orchestrator/simulate', { task: 'hack-example-dot-com' });
    expect(bad.status).toBe(400);
    expect(bad.json().error.details.length).toBeGreaterThan(0);
    expect((await b.post('/orchestrator/simulate', { task: 'campaign-performance', approve: true })).status).toBe(400);
    expect((await b.post('/orchestrator/simulate', {})).status).toBe(400);
  });

  it('analysis routes are read-only: running them adds nothing to the store or the audit log', async (ctx) => {
    needEngine(ctx);
    const b = await boot();
    const before = (await b.get('/audit')).json().chain.rows;
    const csv = ['Campaign name,Ad set name,Amount spent (EGP),Results,Result type,Impressions,Link clicks,Reach', 'Invented,Set A,100,5,Leads,1000,10,500'].join('\n');
    expect((await b.post('/analyze/performance', { csv, targetCost: 30 })).status).toBe(200);
    expect((await b.post('/orchestrator/simulate', { task: 'campaign-performance' })).status).toBeLessThan(500);
    expect((await b.post('/research', {})).status).toBeGreaterThanOrEqual(400);
    const after = (await b.get('/audit')).json();
    expect(after.chain.rows).toBe(before);
    expect((await b.get('/projects')).json().projects).toEqual([]);
  });

  it('parallel creates all succeed with distinct ids and the audit chain stays valid', async (ctx) => {
    needEngine(ctx);
    const b = await boot();
    const rs = await Promise.all(Array.from({ length: 12 }, (_, i) => b.post('/projects/create', { name: `Invented parallel ${i}` })));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect(new Set(rs.map((r) => r.json().project.id)).size).toBe(12);
    const a = (await b.get('/audit')).json();
    expect(a.chain).toMatchObject({ ok: true, rows: 12 });
  });

  it('GET routes with a body are refused (413) and a store POST with the wrong method is 405', async (ctx) => {
    needEngine(ctx);
    const b = await boot();
    expect((await call(b.port, { path: '/projects', body: '{}', headers: { 'Content-Type': 'application/json' } })).status).toBe(413);
    expect((await call(b.port, { method: 'GET', path: '/projects/create' })).status).toBe(405);
    expect((await call(b.port, { method: 'POST', path: '/audit', body: '{}', headers: { 'Content-Type': 'application/json' } })).status).toBe(413); // a body on a GET route is refused first
    expect((await call(b.port, { method: 'POST', path: '/audit' })).status).toBe(405);
  });
});
