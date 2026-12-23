// REAL check 5: the local storage file, looked at from OUTSIDE the bridge with a second, read-only
// node:sqlite connection: integrity, WAL files, schema version, an independent re-computation of the audit
// hash chain, append-only triggers, and reopening after a hard kill.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { cleanup, freshDataDir, get, hardKill, post, previewAndRun, spent, startChild, type Child } from './helpers/real-bridge';

const LONG = 120000;
const sha = (t: string) => createHash('sha256').update(t).digest('hex');
// the same stable JSON the store uses (sorted keys), re-written here so the check is independent
const canonical = (value: unknown): string => JSON.stringify(value, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, (v as any)[k]])) : v));

/** Re-computes the audit chain from the raw rows with no help from the engine. */
function verifyChain(db: DatabaseSync): { ok: boolean; rows: number; brokenAt: number | null } {
  let prev = 'genesis';
  const rows = db.prepare('SELECT * FROM audit ORDER BY seq').all() as any[];
  for (const r of rows) {
    const row = { at: r.at, actor: r.actor, action: r.action, projectId: r.project_id, detail: JSON.parse(r.detail_json) };
    if (r.prev_hash !== prev || r.hash !== sha(prev + canonical(row))) return { ok: false, rows: rows.length, brokenAt: r.seq };
    prev = r.hash;
  }
  return { ok: true, rows: rows.length, brokenAt: null };
}
const readOnly = (file: string) => new DatabaseSync(file, { readOnly: true });

describe('REAL local storage file', () => {
  let dir = '';
  let c: Child;
  let projectId = '';
  let expectedSpend = 0;

  beforeAll(async () => {
    dir = freshDataDir();
    c = await startChild(dir);
    projectId = (await post(c.port, '/projects/create', { name: 'Storage check' })).json().project.id;
    expect((await post(c.port, '/projects/create', { name: 'Second project' })).status).toBe(200);
    const view = (await post(c.port, '/analyze/performance', { csv: 'Campaign name,Results,Amount spent (EGP),Impressions\nGarden Flats,4,200,5000\n' })).json().result;
    expect((await post(c.port, '/projects/items/save', { projectId, title: 'Saved performance', result: view })).status).toBe(200);
    expect((await post(c.port, '/approvals/record', { projectId, action: 'recommendation.keep', text: 'Keep the best ad set.', limits: {}, decision: 'approve' })).status).toBe(200);
    expect((await post(c.port, '/approvals/record', { action: 'recommendation.stop', text: 'Stop the weak ad set.', decision: 'refuse' })).status).toBe(200);
    for (const p of ['Storage caption one.', 'Storage caption two.', 'Storage caption three.']) expect((await previewAndRun(c.port, p)).run.status).toBe(200);
    expectedSpend = (await spent(c.port))!;
    expect((await post(c.port, '/projects/archive', { projectId })).status).toBe(200);
    expect((await post(c.port, '/projects/restore', { projectId })).status).toBe(200);
    expect((await post(c.port, '/store/backup', {})).status).toBe(200);
    // refused saves must leave no trace in the file
    expect((await post(c.port, '/projects/items/save', { projectId, title: 'Bad', result: { ...view, rows: [{ campaign: 'owner@private.example.test' }] } })).status).toBe(400);
    expect((await post(c.port, '/projects/create', { name: 'call 0100 123 4567' })).status).toBe(400);
  }, LONG);
  afterAll(cleanup);

  it('while the bridge RUNS: a second read-only connection sees a healthy WAL database with the same numbers', () => {
    const file = join(dir, 'collector.db');
    expect(existsSync(`${file}-wal`)).toBe(true); // write-ahead log is in use
    const db = readOnly(file);
    expect((db.prepare('PRAGMA integrity_check').get() as any).integrity_check).toBe('ok');
    expect((db.prepare('PRAGMA journal_mode').get() as any).journal_mode).toBe('wal');
    expect((db.prepare('PRAGMA foreign_key_check').all() as any[]).length).toBe(0);
    expect(Number((db.prepare("SELECT value FROM meta WHERE key='schema_version'").get() as any).value)).toBeGreaterThanOrEqual(1);
    const spendRows = db.prepare("SELECT key, value FROM meta WHERE key LIKE 'spend:%'").all() as any[];
    expect(spendRows).toHaveLength(1);
    expect(spendRows[0].key).toBe(`spend:${new Date().toISOString().slice(0, 10)}`);
    expect(Number(spendRows[0].value)).toBe(expectedSpend);
    expect((db.prepare('SELECT count(*) AS n FROM projects').get() as any).n).toBe(2);
    expect((db.prepare('SELECT count(*) AS n FROM project_items').get() as any).n).toBe(1);
    expect((db.prepare('SELECT count(*) AS n FROM approvals').get() as any).n).toBe(2);
    expect(verifyChain(db)).toMatchObject({ ok: true });
    db.close();
  });

  it('the data folder holds only the database (and its WAL files) and a backups folder; the backup is a complete SQLite file', () => {
    const names = readdirSync(dir).sort();
    expect(names.filter((n) => !['backups', 'collector.db', 'collector.db-shm', 'collector.db-wal'].includes(n))).toEqual([]);
    const backups = readdirSync(join(dir, 'backups'));
    expect(backups).toHaveLength(1);
    expect(backups[0]).toMatch(/^collector-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.db$/);
    const b = readOnly(join(dir, 'backups', backups[0]));
    expect((b.prepare('PRAGMA integrity_check').get() as any).integrity_check).toBe('ok');
    expect(verifyChain(b).ok).toBe(true);
    b.close();
  });

  it('no personal data, key or refused text reached the file (searched in the raw bytes of the database and its WAL)', async () => {
    const files = ['collector.db', 'collector.db-wal'].map((f) => join(dir, f)).filter(existsSync);
    for (const f of files) {
      const bytes = readFileSync(f).toString('latin1');
      for (const secret of ['private.example', '0100 123 4567', 'test-key-not-real', 'sk-ant', 'Stop the weak ad set', 'Keep the best ad set']) expect(bytes, `${f} must not contain ${secret}`).not.toContain(secret);
    }
  });

  it('after a HARD KILL: the files are reopened by the bridge, integrity and chain are fine, numbers are unchanged', async () => {
    await hardKill(c);
    const file = join(dir, 'collector.db');
    // a separate read-only look at the files exactly as the kill left them (copied, so SQLite recovery cannot change the originals)
    const copyDir = freshDataDir();
    for (const s of ['', '-wal', '-shm']) if (existsSync(file + s)) copyFileSync(file + s, join(copyDir, `collector.db${s}`));
    const probe = new DatabaseSync(join(copyDir, 'collector.db'));
    expect((probe.prepare('PRAGMA integrity_check').get() as any).integrity_check).toBe('ok');
    const rowsBefore = (probe.prepare('SELECT count(*) AS n FROM audit').get() as any).n;
    expect(verifyChain(probe)).toMatchObject({ ok: true, rows: rowsBefore });
    probe.close();

    c = await startChild(dir);
    const st = (await get(c.port, '/store/status')).json();
    expect(st).toMatchObject({ available: true, integrity: true, projects: 2, audit: { ok: true, rows: rowsBefore } });
    expect(await spent(c.port)).toBe(expectedSpend);
    expect((await post(c.port, '/projects/items', { projectId })).json().items).toHaveLength(1);
    // a second hard kill right after the restart, then a third start: still the same
    await hardKill(c);
    c = await startChild(dir);
    expect((await get(c.port, '/store/status')).json()).toMatchObject({ available: true, integrity: true, audit: { ok: true, rows: rowsBefore } });
  }, LONG);

  it('the audit log is append-only at the file level (triggers) and a one-letter change breaks the chain', () => {
    const copyDir = freshDataDir();
    const file = join(copyDir, 'collector.db');
    copyFileSync(join(dir, 'backups', readdirSync(join(dir, 'backups'))[0]), file);
    const db = new DatabaseSync(file);
    expect(() => db.exec("UPDATE audit SET actor = 'x' WHERE seq = 1")).toThrow(/append-only/);
    expect(() => db.exec('DELETE FROM audit WHERE seq = 1')).toThrow(/append-only/);
    // the owner of the computer can drop the trigger and change a row: the chain then shows it
    db.exec('DROP TRIGGER audit_no_update');
    db.exec("UPDATE audit SET detail_json = replace(detail_json, 'Storage', 'Stor4ge') WHERE seq = 1");
    expect(verifyChain(db)).toMatchObject({ ok: false, brokenAt: 1 });
    db.close();
  });

  it('every table is STRICT or constrained: the database refuses a bad kind, a bad decision and a project name that is too long', () => {
    const copyDir = freshDataDir();
    const file = join(copyDir, 'collector.db');
    copyFileSync(join(dir, 'backups', readdirSync(join(dir, 'backups'))[0]), file);
    const db = new DatabaseSync(file);
    db.exec('PRAGMA foreign_keys = ON');
    expect(() => db.exec("INSERT INTO project_items(id, project_id, kind, title, body_json, created_at) SELECT 'x', id, 'bogus', 't', '{}', 'now' FROM projects LIMIT 1")).toThrow();
    expect(() => db.exec("INSERT INTO approvals(id, action, text_hash, limits_json, decision, decided_at) VALUES ('x','a','h','{}','maybe','now')")).toThrow();
    expect(() => db.exec(`INSERT INTO projects(id, name, created_at) VALUES ('y', '${'n'.repeat(121)}', 'now')`)).toThrow();
    expect(() => db.exec("INSERT INTO project_items(id, project_id, kind, title, body_json, created_at) VALUES ('z', 'no-such-project', 'note', 't', '{}', 'now')")).toThrow(); // foreign key
    db.close();
    expect(statSync(file).size).toBeGreaterThan(4096);
  });

  it('the final state after all of the above: a fresh bridge on the same folder reports a healthy store (integrity + audit chain)', async () => {
    const st = (await get(c.port, '/store/status')).json();
    expect(st).toMatchObject({ available: true, integrity: true });
    expect(st.audit.ok).toBe(true);
    const audit = (await get(c.port, '/audit')).json();
    expect(audit.chain.ok).toBe(true);
    const actions = audit.records.map((r: any) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['project.create', 'item.save', 'approval.approve', 'approval.refuse', 'project.archive', 'project.restore', 'store.backup']));
  }, LONG);
});
