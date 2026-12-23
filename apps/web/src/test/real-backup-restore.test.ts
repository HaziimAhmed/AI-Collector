// REAL check 2: backup and restore with real files. A real bridge child process makes a backup
// through the routes; copies of that backup are then DAMAGED on disk in several ways; a bridge started on
// a damaged file stays closed with a reason, the rest of the bridge keeps answering, and a verified
// backup restores the store through /store/restore while it is closed.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, closeSync, writeFileSync, writeSync, ftruncateSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, freshDataDir, get, hardKill, post, previewAndRun, spent, startChild } from './helpers/real-bridge';

const LONG = 120000;
const PRIVATE_TEXT = /AI-Collector-data|aic-real-|[A-Z]:\\/; // a folder path must never be in a reason

let goodDir = '';
let backupName = '';
let spentAtBackup = 0;
let spentLater = 0;

/** Copies the good backup into a new data folder as its database AND as a backup there. */
function folderWithDamagedDb(damage: (file: string) => void): string {
  const dir = freshDataDir();
  mkdirSync(join(dir, 'backups'));
  copyFileSync(join(goodDir, 'backups', backupName), join(dir, 'backups', backupName)); // the verified backup
  copyFileSync(join(goodDir, 'backups', backupName), join(dir, 'collector.db')); // the file that will be damaged
  damage(join(dir, 'collector.db'));
  return dir;
}

const overwrite = (file: string, at: number, bytes: Buffer) => { const fd = openSync(file, 'r+'); writeSync(fd, bytes, 0, bytes.length, at); closeSync(fd); };

const DAMAGES: Record<string, (file: string) => void> = {
  'truncated to 100 bytes': (f) => { const fd = openSync(f, 'r+'); ftruncateSync(fd, 100); closeSync(fd); },
  'truncated to half': (f) => { const fd = openSync(f, 'r+'); ftruncateSync(fd, Math.floor(readFileSync(f).length / 2)); closeSync(fd); },
  'one letter of an audit record flipped': (f) => {
    const data = readFileSync(f);
    const at = data.indexOf('project.create');
    expect(at, 'the audit text is in the file').toBeGreaterThan(0);
    overwrite(f, at + 13, Buffer.from('X')); // project.creatX
  },
  'file header overwritten': (f) => overwrite(f, 0, Buffer.from('NOT A DATABASE!!')),
  'bytes in the middle zeroed': (f) => { const size = readFileSync(f).length; overwrite(f, Math.floor(size / 2), Buffer.alloc(2048)); },
  'random garbage of the same size': (f) => { const size = readFileSync(f).length; writeFileSync(f, Buffer.from(Array.from({ length: size }, (_, i) => (i * 131 + 7) % 251))); },
  'emptied to 0 bytes (backups exist)': (f) => writeFileSync(f, Buffer.alloc(0)),
};

describe('REAL backup and restore with damaged files', () => {
  beforeAll(async () => {
    goodDir = freshDataDir();
    const c = await startChild(goodDir);
    expect((await post(c.port, '/projects/create', { name: 'Alpha launch' })).status).toBe(200);
    expect((await post(c.port, '/approvals/record', { action: 'recommendation.stop', text: 'Stop the weak ad set.', decision: 'approve' })).status).toBe(200);
    expect((await previewAndRun(c.port, 'Write one caption for the backup test.')).run.status).toBe(200);
    spentAtBackup = (await spent(c.port))!;
    const b = await post(c.port, '/store/backup', {});
    expect(b.status).toBe(200);
    backupName = b.json().backup.file;
    // later changes that the backup does not have
    expect((await post(c.port, '/projects/create', { name: 'Beta later' })).status).toBe(200);
    for (const p of ['Later caption one.', 'Later caption two.']) expect((await previewAndRun(c.port, p)).run.status).toBe(200);
    spentLater = (await spent(c.port))!;
    expect(spentLater).toBeGreaterThan(spentAtBackup);
    await hardKill(c);
  }, LONG);
  afterAll(cleanup);

  it('the backup file is a real SQLite file the restore route accepts, and it is listed', async () => {
    const bytes = readFileSync(join(goodDir, 'backups', backupName));
    expect(bytes.subarray(0, 16).toString('latin1')).toBe('SQLite format 3\0');
    const c = await startChild(goodDir);
    const list = (await get(c.port, '/store/backups')).json().backups;
    expect(list.map((b: any) => b.file)).toContain(backupName);
  }, LONG);

  for (const [name, damage] of Object.entries(DAMAGES)) {
    it(`damaged copy (${name}): the store stays closed with a reason, the rest answers, a verified backup restores it while closed`, async () => {
      const dir = folderWithDamagedDb(damage);
      let c = await startChild(dir);
      const status = await get(c.port, '/store/status');
      expect(status.status).toBe(200);
      const body = status.json();
      expect(body.available).toBe(false);
      expect(typeof body.reason).toBe('string');
      expect(body.reason.length).toBeGreaterThan(10);
      expect(body.reason).not.toMatch(PRIVATE_TEXT);
      // the rest of the bridge still answers
      for (const path of ['/status', '/agents', '/tasks', '/skills', '/connector/status', '/store/backups']) expect((await get(c.port, path)).status, path).toBe(200);
      expect((await post(c.port, '/connector/preview', { prompt: 'Preview works while the store is closed.' })).status).toBe(200);
      // store routes and the connector refuse with 503 store-unavailable (fail-closed): nothing runs
      for (const path of ['/projects', '/audit']) {
        const r = await get(c.port, path);
        expect(r.status, path).toBe(503);
        expect(r.json().error.code).toBe('store-unavailable');
      }
      expect((await post(c.port, '/projects/create', { name: 'Never saved' })).status).toBe(503);
      const run = await previewAndRun(c.port, 'This must not run while closed.');
      expect(run.run.status).toBe(503);
      expect(run.run.json().error.code).toBe('store-unavailable');
      expect((await get(c.port, '/connector/status')).json().result.spentTodayUsd).toBeNull();

      // restore the verified backup while closed
      const restored = await post(c.port, '/store/restore', { file: backupName });
      expect(restored.status).toBe(200);
      expect(restored.json().restored).toMatchObject({ file: backupName, projects: 1, whileClosed: true });
      const after = (await get(c.port, '/store/status')).json();
      expect(after).toMatchObject({ available: true, integrity: true, audit: { ok: true }, projects: 1 });
      const names = (await get(c.port, '/projects')).json().projects.map((p: any) => p.name);
      expect(names).toEqual(['Alpha launch']);
      const audit = (await get(c.port, '/audit')).json();
      expect(audit.chain.ok).toBe(true);
      expect(audit.records[0]).toMatchObject({ action: 'store.restore', actor: 'owner' });
      // the damaged file was kept as a safety copy (never silently deleted)
      const safety = readdirSync(join(dir, 'backups')).filter((f) => f.endsWith('-before-restore.db'));
      expect(safety.length).toBe(1);
      // the store works again, also after a hard kill and a restart
      expect((await post(c.port, '/projects/create', { name: 'Works again' })).status).toBe(200);
      await hardKill(c);
      c = await startChild(dir);
      expect((await get(c.port, '/store/status')).json()).toMatchObject({ available: true, integrity: true, audit: { ok: true }, projects: 2 });
      // the spending book comes from the restored backup and works
      expect(await spent(c.port)).toBe(spentAtBackup);
      expect((await previewAndRun(c.port, 'A call after restore.')).run.status).toBe(200);
      expect((await get(c.port, '/audit')).json().chain.ok).toBe(true);
    }, LONG);
  }

  it('a DAMAGED backup is refused by /store/restore and the working store is not touched', async () => {
    const dir = freshDataDir();
    const c = await startChild(dir);
    expect((await post(c.port, '/projects/create', { name: 'Keep me' })).status).toBe(200);
    expect((await previewAndRun(c.port, 'Caption before the bad restore.')).run.status).toBe(200);
    const s = (await spent(c.port))!;
    mkdirSync(join(dir, 'backups'), { recursive: true });
    // plant backups with valid names but damaged contents
    const planted: Record<string, (f: string) => void> = {
      'collector-2026-01-01T00-00-00-000Z.db': DAMAGES['one letter of an audit record flipped'],
      'collector-2026-01-02T00-00-00-000Z.db': DAMAGES['truncated to half'],
      'collector-2026-01-03T00-00-00-000Z.db': DAMAGES['file header overwritten'],
    };
    for (const [file, damage] of Object.entries(planted)) {
      copyFileSync(join(goodDir, 'backups', backupName), join(dir, 'backups', file));
      damage(join(dir, 'backups', file));
      const before = readFileSync(join(dir, 'backups', file));
      const r = await post(c.port, '/store/restore', { file });
      expect(r.status, file).toBe(400);
      expect(r.json().error.message).toMatch(/cannot be restored/);
      expect(readFileSync(join(dir, 'backups', file)).equals(before), 'the backup file itself is unchanged').toBe(true);
      expect((await get(c.port, '/projects')).json().projects.map((p: any) => p.name)).toEqual(['Keep me']);
      expect(await spent(c.port)).toBe(s);
    }
    // names that are not backups from the list are refused
    for (const bad of ['../collector.db', 'collector.db', 'x.db', '..\\collector.db', 'collector-2026-01-01T00-00-00-000Z.db.exe']) {
      expect((await post(c.port, '/store/restore', { file: bad })).status, bad).toBe(400);
    }
    expect((await post(c.port, '/store/restore', { file: 'collector-2030-01-01T00-00-00-000Z.db' })).status).toBe(400); // no such file
    expect((await get(c.port, '/audit')).json().chain.ok).toBe(true);
  }, LONG);

  it('R-A-1 (fixed): restoring an older backup while the store is CLOSED carries the later spending total forward', async () => {
    // Copy the real, later database (it holds spentLater), make it closed by flipping one letter of an audit record, restore the older backup.
    const dir = freshDataDir();
    mkdirSync(join(dir, 'backups'));
    copyFileSync(join(goodDir, 'backups', backupName), join(dir, 'backups', backupName));
    for (const suffix of ['', '-wal', '-shm']) if (existsSync(join(goodDir, 'collector.db' + suffix))) copyFileSync(join(goodDir, 'collector.db' + suffix), join(dir, 'collector.db' + suffix));
    const prep = new DatabaseSync(join(dir, 'collector.db'));
    prep.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    prep.close();
    overwrite(join(dir, 'collector.db'), readFileSync(join(dir, 'collector.db')).indexOf('project.create') + 13, Buffer.from('X'));
    const c = await startChild(dir);
    expect((await get(c.port, '/store/status')).json()).toMatchObject({ available: false });
    expect((await post(c.port, '/store/restore', { file: backupName })).status).toBe(200);
    const afterClosedRestore = (await spent(c.port))!;
    expect(afterClosedRestore).toBe(spentLater); // fixed: read from the closed file's safety copy, never lowered
    expect(afterClosedRestore).toBeGreaterThan(spentAtBackup);
    // The safety copy still holds the later total, so nothing is lost for good; it just is not carried over.
    const safety = readdirSync(join(dir, 'backups')).filter((f) => f.endsWith('-before-restore.db'));
    expect(safety.length).toBe(1);
    const db = new DatabaseSync(join(dir, 'backups', safety[0]), { readOnly: true });
    const rows = db.prepare("SELECT key, value FROM meta WHERE key LIKE 'spend:%'").all() as { value: string }[];
    db.close();
    expect(rows.map((r) => Number(r.value))).toContain(spentLater);
  }, LONG);
});
