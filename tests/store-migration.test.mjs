// Store schema 2: a real schema-1 file (made from the OLD table definitions, kept below) is
// upgraded safely when opened. Temporary files only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, existsSync, renameSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore, openChecked, StoreError, SCHEMA_VERSION, canonical } from '../src/store/store.mjs';

// The schema-1 definitions, copied as they were before schema 2.
const OLD_DDL = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY, name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  created_at TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1))) STRICT;
CREATE TABLE IF NOT EXISTS project_items (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
  kind TEXT NOT NULL CHECK (kind IN ('report', 'note', 'template')),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200), body_json TEXT NOT NULL,
  created_at TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id), action TEXT NOT NULL,
  text_hash TEXT NOT NULL, limits_json TEXT NOT NULL, decision TEXT NOT NULL CHECK (decision IN ('approve', 'refuse')),
  decided_at TEXT NOT NULL, used_at TEXT) STRICT;
CREATE TABLE IF NOT EXISTS audit (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL,
  project_id TEXT, detail_json TEXT NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL) STRICT;
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT, 'audit is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT, 'audit is append-only'); END;
`;
const sha = (t) => createHash('sha256').update(t).digest('hex');
const dirs = [];
const tmp = () => { const d = mkdtempSync(path.join(tmpdir(), 'store-mig-')); dirs.push(d); return d; };
test.after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

// Builds a schema-1 file with real data and a valid audit chain.
function makeV1(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(OLD_DDL);
  db.prepare('INSERT INTO meta(key, value) VALUES (?, ?)').run('schema_version', '1');
  db.prepare('INSERT INTO meta(key, value) VALUES (?, ?)').run('spend:2026-12-01', '1.5');
  db.prepare('INSERT INTO projects(id, name, created_at, archived) VALUES (?, ?, ?, ?)').run('p1', 'Old project', '2026-12-01T10:00:00.000Z', 0);
  db.prepare('INSERT INTO projects(id, name, created_at, archived) VALUES (?, ?, ?, ?)').run('p2', 'Old archived', '2026-12-01T10:01:00.000Z', 1);
  db.prepare('INSERT INTO project_items(id, project_id, kind, title, body_json, created_at) VALUES (?, ?, ?, ?, ?, ?)').run('i1', 'p1', 'note', 'Old note', '{"text":"kept"}', '2026-12-01T10:02:00.000Z');
  db.prepare('INSERT INTO approvals(id, project_id, action, text_hash, limits_json, decision, decided_at, used_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run('a1', 'p1', 'old.action', sha('x'), '{}', 'approve', '2026-12-01T10:03:00.000Z', null);
  let prev = 'genesis';
  [['project.create', 'p1', { name: 'Old project' }], ['item.save', 'p1', { id: 'i1', kind: 'note', title: 'Old note' }]].forEach(([action, projectId, detail], n) => {
    const row = { at: `2026-12-01T10:0${n}:00.000Z`, actor: 'owner', action, projectId, detail };
    const hash = sha(prev + canonical(row));
    db.prepare('INSERT INTO audit(at, actor, action, project_id, detail_json, prev_hash, hash) VALUES (?, ?, ?, ?, ?, ?, ?)').run(row.at, 'owner', action, projectId, canonical(detail), prev, hash);
    prev = hash;
  });
  db.close();
}
const peek = (file, sql) => { const db = new DatabaseSync(file); try { return db.prepare(sql).all(); } finally { db.close(); } };

test('a schema-1 file is upgraded on open: data intact, backup made, one audit record, integrity ok', () => {
  assert.equal(SCHEMA_VERSION, 2);
  const file = path.join(tmp(), 'v1.db');
  makeV1(file);
  const s = openChecked(file);
  try {
    assert.equal(s.schemaVersion(), 2);
    assert.deepEqual(s.listProjects().map((p) => [p.id, p.name, p.archived]), [['p1', 'Old project', 0], ['p2', 'Old archived', 1]]);
    assert.equal(s.listItems('p1')[0].body.text, 'kept');
    assert.equal(s.listApprovals('p1')[0].action, 'old.action');
    assert.equal(s.spentOn('2026-12-01'), 1.5);
    assert.equal(s.getProject('p1').description, '');
    assert.equal(s.integrity(), true);
    assert.equal(s.verifyAudit().ok, true);
    const actions = s.listAudit().map((a) => a.action);
    assert.deepEqual(actions, ['store.migrated', 'item.save', 'project.create']);
    assert.equal(s.listAudit()[0].detail.from, 1);
    // the new tables work right away
    const agent = s.insertAgent({ projectId: 'p1', name: 'A', role: 'r', department: 'd' });
    assert.equal(s.getAgent(agent).status, 'idle');
    for (const t of ['agents', 'tasks', 'campaigns', 'publishing_permissions', 'project_connections']) assert.ok(s._db.prepare(`SELECT count(*) AS n FROM ${t}`).get().n >= 0, t);
    assert.equal(s.verifyAudit().ok, true);
  } finally { s.close(); }
  // the safety copy is a good schema-1 file with the old data and no migration record
  const backup = `${file}.pre-schema2.bak`;
  assert.ok(existsSync(backup));
  assert.equal(peek(backup, "SELECT value FROM meta WHERE key = 'schema_version'")[0].value, '1');
  assert.equal(peek(backup, 'SELECT count(*) AS n FROM audit')[0].n, 2);
  assert.equal(peek(backup, 'PRAGMA integrity_check')[0].integrity_check, 'ok');
});

test('opening an upgraded file again does not migrate twice', () => {
  const file = path.join(tmp(), 'v1.db');
  makeV1(file);
  openChecked(file).close();
  const again = openChecked(file);
  try {
    assert.equal(again.listAudit().filter((a) => a.action === 'store.migrated').length, 1);
    assert.equal(again.schemaVersion(), 2);
  } finally { again.close(); }
  assert.equal(readdirSync(path.dirname(file)).filter((f) => f.endsWith('.bak')).length, 1);
});

test('a failed upgrade leaves the original file as it was and the store closed', () => {
  const dir = tmp();
  const file = path.join(dir, 'v1.db');
  makeV1(file);
  const extra = new DatabaseSync(file);
  extra.exec('CREATE TABLE agents (oops TEXT)'); // blocks the upgrade
  extra.close();
  const before = JSON.stringify([peek(file, 'SELECT * FROM projects'), peek(file, 'SELECT * FROM audit'), peek(file, 'SELECT * FROM meta')]);
  assert.throws(() => openChecked(file), (e) => e instanceof StoreError && /did not work/.test(e.message) && /left as it was/.test(e.message));
  assert.equal(JSON.stringify([peek(file, 'SELECT * FROM projects'), peek(file, 'SELECT * FROM audit'), peek(file, 'SELECT * FROM meta')]), before);
  assert.equal(peek(file, "SELECT value FROM meta WHERE key = 'schema_version'")[0].value, '1');
  assert.equal(peek(file, "SELECT count(*) AS n FROM pragma_table_info('projects') WHERE name = 'description'")[0].n, 0);
  // the file is released: it can be moved
  renameSync(file, path.join(dir, 'moved.db'));
  assert.ok(existsSync(path.join(dir, 'moved.db')));
});

test('a file from a newer version is still refused and not changed', () => {
  const file = path.join(tmp(), 'new.db');
  const s = openStore(file);
  s._db.prepare("UPDATE meta SET value = '3' WHERE key = 'schema_version'").run();
  s.close();
  assert.throws(() => openChecked(file), (e) => e instanceof StoreError && /newer version/.test(e.message));
  assert.equal(peek(file, "SELECT value FROM meta WHERE key = 'schema_version'")[0].value, '3');
});

test('a new file starts at schema 2 with no migration record', () => {
  const s = openChecked(path.join(tmp(), 'fresh.db'));
  try {
    assert.equal(s.schemaVersion(), 2);
    assert.equal(s.listAudit().length, 0);
    assert.equal(s.integrity(), true);
  } finally { s.close(); }
  const mem = openStore(':memory:');
  assert.equal(mem.schemaVersion(), 2);
  mem.close();
});

test('schema 2 tables refuse impossible values', () => {
  const s = openStore(':memory:');
  const p = s.createProject('Invented');
  const bad = (sql, ...args) => assert.throws(() => s._db.prepare(sql).run(...args), /constraint|CHECK/i);
  bad("INSERT INTO agents(id, name, role, department, status, created_at, updated_at) VALUES ('a','n','r','d','flying','t','t')");
  bad("INSERT INTO tasks(id, project_id, title, status, created_at, updated_at) VALUES ('t', ?, 'x', 'finished', 't', 't')", p);
  bad("INSERT INTO tasks(id, project_id, title, priority, created_at, updated_at) VALUES ('t', ?, 'x', 'urgent', 't', 't')", p);
  bad("INSERT INTO campaigns(id, project_id, name, stage, brief_json, config_json, version, created_at, updated_at) VALUES ('c', ?, 'n', 'live', '{}', '{}', 1, 't', 't')", p);
  bad("INSERT INTO publishing_permissions(project_id, channel, allowed, decided_at) VALUES (?, 'x', 2, 't')", p);
  assert.equal(s.getPublishingPermission(p, 'meta'), false); // no record means no
  s.close();
});

test('nested store steps are all-or-nothing', () => {
  const s = openStore(':memory:');
  const p = s.createProject('Invented');
  assert.throws(() => s.transaction(() => { s.setProjectConnection(p, 'tool-a', true); throw new Error('stop'); }), /stop/);
  assert.equal(s.listProjectConnections(p).length, 0);
  s.transaction(() => { s.setProjectConnection(p, 'tool-a', true); });
  assert.equal(s.listProjectConnections(p).length, 1);
  assert.equal(s.verifyAudit().ok, true);
  s.close();
});
