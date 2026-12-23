// Archive and restore projects, list and restore backups, and the privacy reason on refusals.
// Each run uses its own temporary data folder (bridge-helpers), never the owner's store.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SAMPLES } from '@/api/engine-samples';
import { call, startHarness, type Reply } from './bridge-helpers';
import { enginePresent, needEngine } from './engine-presence';

describe('bridge: archive, restore and backups', () => {
  let port = 0;
  let dataDir = '';
  let stop = () => {};
  const replies: Reply[] = [];
  const get = async (path: string) => { const r = await call(port, { path }); replies.push(r); return r; };
  const post = async (path: string, value: unknown) => {
    const r = await call(port, { method: 'POST', path, body: JSON.stringify(value), headers: { 'Content-Type': 'application/json' } });
    replies.push(r);
    return r;
  };
  const actions = async () => (await get('/audit')).json().records.map((r: { action: string }) => r.action) as string[];

  beforeAll(async () => {
    if (!enginePresent) return;
    const h = await startHarness();
    port = h.port;
    dataDir = h.dataDir;
    stop = () => h.child.kill();
  }, 30000);
  afterAll(() => stop());

  it('archives and restores a project, one audit record each; an archived project is read-only', async (ctx) => {
    needEngine(ctx);
    const p = (await post('/projects/create', { name: 'Invented archive' })).json().project;
    expect((await post('/projects/items/save', { projectId: p.id, title: 'Invented', result: SAMPLES.leadQuality.data })).status).toBe(200);
    const archived = await post('/projects/archive', { projectId: p.id });
    expect(archived.status).toBe(200);
    expect(archived.json().project).toMatchObject({ id: p.id, archived: true });
    expect((await actions())[0]).toBe('project.archive');
    expect((await post('/projects/items', { projectId: p.id })).json().items).toHaveLength(1); // still readable
    const save = await post('/projects/items/save', { projectId: p.id, title: 'Invented 2', result: SAMPLES.leadQuality.data });
    expect(save.status).toBe(400);
    expect(save.json().error.message).toMatch(/archived/);
    expect(save.json().error.reason).toBeUndefined(); // not a privacy refusal
    expect((await post('/projects/archive', { projectId: p.id })).status).toBe(400); // already archived
    const restored = await post('/projects/restore', { projectId: p.id });
    expect(restored.json().project).toMatchObject({ id: p.id, archived: false });
    expect((await actions()).slice(0, 2)).toEqual(['project.restore', 'project.archive']);
    expect((await post('/projects/restore', { projectId: p.id })).status).toBe(400); // not archived
    expect((await get('/audit')).json().chain.ok).toBe(true);
  });

  it('archive and restore refuse bad input', async (ctx) => {
    needEngine(ctx);
    expect((await post('/projects/archive', { projectId: 'not-an-id' })).status).toBe(400);
    expect((await post('/projects/archive', { projectId: '00000000-0000-0000-0000-000000000000' })).status).toBe(400);
    expect((await post('/projects/archive', {})).status).toBe(400);
    expect((await post('/projects/restore', { projectId: 'x', extra: 1 })).status).toBe(400);
    expect((await call(port, { path: '/projects/archive' })).status).toBe(405);
  });

  it('lists backups (names only, no folder path) and restores one: safety copy first, one audit record, later changes gone', async (ctx) => {
    needEngine(ctx);
    const keep = (await post('/projects/create', { name: 'Invented before backup' })).json().project;
    const backup = (await post('/store/backup', {})).json().backup;
    const later = (await post('/projects/create', { name: 'Invented after backup' })).json().project;
    const list = (await get('/store/backups')).json();
    expect(list.folder).toBe('AI-Collector-data/backups');
    expect(list.backups.map((b: { file: string }) => b.file)).toContain(backup.file);
    expect(JSON.stringify(list)).not.toMatch(/[A-Za-z]:\\\\|aic-store|\/tmp/);
    const r = await post('/store/restore', { file: backup.file });
    expect(r.status).toBe(200);
    const restored = r.json().restored;
    expect(restored.file).toBe(backup.file);
    expect(restored.safetyCopy).toMatch(/^collector-.*-before-restore\.db$/);
    expect(existsSync(join(dataDir, 'backups', restored.safetyCopy))).toBe(true);
    const ids = (await get('/projects')).json().projects.map((p: { id: string }) => p.id);
    expect(ids).toContain(keep.id);
    expect(ids).not.toContain(later.id); // made after the backup, so it is gone (it is in the safety copy)
    const audit = (await get('/audit')).json();
    expect(audit.chain.ok).toBe(true);
    expect(audit.records[0]).toMatchObject({ action: 'store.restore', detail: { file: backup.file, safetyCopy: restored.safetyCopy } });
    expect((await get('/store/status')).json()).toMatchObject({ available: true, integrity: true });
    // The safety copy is listed and can bring the later project back.
    expect((await get('/store/backups')).json().backups.some((b: { file: string; safetyCopy: boolean }) => b.file === restored.safetyCopy && b.safetyCopy)).toBe(true);
    expect((await post('/store/restore', { file: restored.safetyCopy })).status).toBe(200);
    expect((await get('/projects')).json().projects.map((p: { id: string }) => p.id)).toContain(later.id);
  });

  it('refuses a name not from the list, a missing file and a damaged backup, and the store stays as it was', async (ctx) => {
    needEngine(ctx);
    const before = (await get('/projects')).json().projects;
    for (const file of ['../collector.db', 'collector.db', 'evil.db', 'collector-2026-12-12T10-00-00-000Z.db.exe', 42]) {
      expect((await post('/store/restore', { file })).status, String(file)).toBe(400);
    }
    expect((await post('/store/restore', { file: 'collector-2001-01-01T00-00-00-000Z.db' })).json().error.message).toMatch(/No backup/);
    expect((await post('/store/restore', { file: 'x', extra: 1 })).status).toBe(400);
    // Damage a copy of a real backup: the restore must refuse it and change nothing.
    const good = (await post('/store/backup', {})).json().backup.file;
    const damaged = 'collector-2001-01-01T00-00-00-001Z.db';
    const bytes = readFileSync(join(dataDir, 'backups', good));
    bytes.fill(0x41, 0, 100); // breaks the file header
    writeFileSync(join(dataDir, 'backups', damaged), bytes);
    const r = await post('/store/restore', { file: damaged });
    expect(r.status).toBe(400);
    expect(r.json().error.message).toMatch(/cannot be restored/);
    expect((await get('/projects')).json().projects).toEqual(before);
    expect((await get('/store/status')).json()).toMatchObject({ available: true, integrity: true, audit: { ok: true } });
    expect(readdirSync(dataDir).filter((f) => f.includes('restore-check'))).toEqual([]);
  });

  it('refuses a real database whose audit chain was tampered with (the store\'s own check), and changes nothing', async (ctx) => {
    needEngine(ctx);
    const before = (await get('/projects')).json().projects;
    const good = (await post('/store/backup', {})).json().backup.file;
    const tampered = 'collector-2001-01-01T00-00-00-002Z.db';
    writeFileSync(join(dataDir, 'backups', tampered), readFileSync(join(dataDir, 'backups', good)));
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(join(dataDir, 'backups', tampered));
    db.exec("DROP TRIGGER audit_no_update; UPDATE audit SET actor = 'someone-else' WHERE seq = 1;");
    db.close();
    const r = await post('/store/restore', { file: tampered });
    expect(r.status).toBe(400);
    expect(r.json().error.message).toMatch(/cannot be restored: The audit chain is broken at record 1/);
    expect((await get('/projects')).json().projects).toEqual(before);
    expect((await get('/store/status')).json()).toMatchObject({ available: true, audit: { ok: true } });
    expect((await actions())[0]).toBe('store.backup'); // no restore record was written
  });

  it('marks privacy-guard refusals with reason "privacy" and other refusals without it', async (ctx) => {
    needEngine(ctx);
    const name = await post('/projects/create', { name: 'Call 01001234567' });
    expect(name.status).toBe(400);
    expect(name.json().error).toMatchObject({ code: 'invalid-input', reason: 'privacy' });
    expect(name.body).not.toContain('01001234567');
    const p = (await post('/projects/create', { name: 'Invented privacy' })).json().project;
    const item = await post('/projects/items/save', { projectId: p.id, title: 'x', result: { ...SAMPLES.leadQuality.data, warnings: ['mail person@example.com'] } });
    expect(item.json().error.reason).toBe('privacy');
    expect(item.body).not.toContain('person@example.com');
    const leads = await post('/analyze/leads', { csv: 'id,adSet,receivedAt,outcome\n01001234567,Set A,2026-11-02T09:00:00Z,qualified\n' });
    expect(leads.status).toBe(400);
    expect(leads.json().error.reason).toBe('privacy');
    expect(leads.body).not.toContain('01001234567');
    const plain = await post('/projects/create', { name: '' });
    expect(plain.status).toBe(400);
    expect(plain.json().error.reason).toBeUndefined();
    expect((await post('/research', {})).json().error.reason).toBeUndefined();
  });

  it('no answer claims live', (ctx) => {
    needEngine(ctx);
    for (const r of replies) {
      expect(r.body).not.toMatch(/"live":\s*true/);
      expect(r.headers['x-ai-collector-live']).toBe('false');
    }
  });
});
