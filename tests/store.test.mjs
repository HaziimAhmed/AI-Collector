// Prototype local store (node:sqlite). In-memory, plus one temporary file for backups.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore, openChecked, StoreError, SCHEMA_VERSION } from '../src/store/store.mjs';

let clock = 0;
const now = () => new Date(Date.UTC(2026, 11, 12, 10, 0, clock++)).toISOString();
const fresh = () => openStore(':memory:', { now });

test('projects are separate: items of one project never appear in another', () => {
  const s = fresh();
  const a = s.createProject('Invented project A');
  const b = s.createProject('Invented project B');
  s.saveItem(a, { kind: 'note', title: 'Note for A', body: { text: 'only A' } });
  assert.equal(s.listItems(a).length, 1);
  assert.equal(s.listItems(b).length, 0);
  assert.throws(() => s.listItems('missing'), StoreError);
  assert.equal(s.schemaVersion(), SCHEMA_VERSION);
});

test('personal data and secrets are refused, not saved', () => {
  const s = fresh();
  const p = s.createProject('Invented');
  assert.throws(() => s.saveItem(p, { kind: 'note', title: 'x', body: { t: 'mail a@b.org' } }), /personal data/);
  assert.throws(() => s.saveItem(p, { kind: 'note', title: 'x', body: { t: 'sk-INVENTEDTESTVALUE0000' } }), /personal data/);
  assert.throws(() => s.createProject('Call 01001234567'), /personal data/);
  assert.equal(s.listItems(p).length, 0);
  assert.throws(() => s.saveItem(p, { kind: 'secret', title: 'x', body: {} }), /kind/);
});

test('an unrounded cost can be saved (the privacy fix applies here too)', () => {
  const s = fresh();
  const p = s.createProject('Invented');
  s.saveItem(p, { kind: 'report', title: 'Plan', body: { costPerResult: 55.19101123595506 } });
  assert.equal(s.listItems(p)[0].body.costPerResult, 55.19101123595506);
});

test('an approval covers one exact text and limits, once', () => {
  const s = fresh();
  const p = s.createProject('Invented');
  const request = { action: 'research.run', text: 'the exact brief', limits: { maxCostUsd: 0.5 } };
  const id = s.recordApproval({ projectId: p, ...request, decision: 'approve' });
  assert.throws(() => s.useApproval(id, { ...request, text: 'a changed brief' }), /changed/);
  assert.throws(() => s.useApproval(id, { ...request, limits: { maxCostUsd: 2 } }), /changed/);
  assert.equal(s.useApproval(id, request), true);
  assert.throws(() => s.useApproval(id, request), /already used/);
  const refused = s.recordApproval({ projectId: p, ...request, decision: 'refuse' });
  assert.throws(() => s.useApproval(refused, request), /refused/);
});

test('the audit log cannot be edited or deleted, and tampering is detected', () => {
  const s = fresh();
  s.createProject('Invented');
  s.audit('owner', 'note', null, { ok: true });
  assert.equal(s.verifyAudit().ok, true);
  assert.throws(() => s._db.exec("UPDATE audit SET actor = 'x'"), /append-only/);
  assert.throws(() => s._db.exec('DELETE FROM audit'), /append-only/);
  s._db.exec('DROP TRIGGER audit_no_update'); // someone with the file bypasses the app
  s._db.exec("UPDATE audit SET actor = 'intruder' WHERE seq = 1");
  assert.deepEqual(s.verifyAudit(), { ok: false, rows: 2, brokenAt: 1 });
});

test('audit details are masked', () => {
  const s = fresh();
  s.audit('owner', 'note', null, { contact: 'someone@example.org' });
  const row = s._db.prepare('SELECT detail_json FROM audit').get();
  assert.doesNotMatch(row.detail_json, /example\.org/);
  assert.equal(s.verifyAudit().ok, true);
});

test('a failed write leaves nothing behind', () => {
  const s = fresh();
  const before = s.verifyAudit().rows;
  assert.throws(() => s.saveItem('missing', { kind: 'note', title: 't', body: {} }));
  assert.equal(s.verifyAudit().rows, before);
});

test('backup and restore round trip, and a broken chain refuses to open', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'collector-store-'));
  try {
    const file = path.join(dir, 'collector.db');
    const s = openStore(file, { now });
    const p = s.createProject('Invented');
    s.saveItem(p, { kind: 'note', title: 'Kept', body: { n: 1 } });
    const copy = s.backupTo(path.join(dir, 'backup.db'));
    s.close();

    const restored = openChecked(copy, { now });
    assert.equal(restored.listItems(p)[0].title, 'Kept');
    assert.equal(restored.integrity(), true);
    restored._db.exec('DROP TRIGGER audit_no_update');
    restored._db.exec("UPDATE audit SET action = 'forged' WHERE seq = 1");
    restored.close();
    assert.throws(() => openChecked(copy, { now }), /audit chain is broken at record 1/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('approvals and audit can be listed read-only; the approved text is never returned', () => {
  const s = fresh();
  const p = s.createProject('Invented list project');
  const id = s.recordApproval({ projectId: p, action: 'report.save', text: 'Save the invented report', limits: { max: 1 }, decision: 'approve' });
  s.recordApproval({ action: 'global.thing', text: 'x', decision: 'refuse' });
  const list = s.listApprovals(p);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, id);
  assert.equal(list[0].usedAt, null);
  assert.ok(!JSON.stringify(list).includes('Save the invented report'));
  assert.equal(s.listApprovals().length, 1);
  assert.throws(() => s.listApprovals('missing'), StoreError);
  const audit = s.listAudit({ limit: 2 });
  assert.equal(audit.length, 2);
  assert.ok(audit[0].seq > audit[1].seq);
  assert.equal(s.listAudit({ limit: 99999 }).length, 3);
});

test('archive and restore: nothing is deleted, each change is one audit record, archived projects are read-only', () => {
  const s = fresh();
  const p = s.createProject('Invented archive test');
  s.saveItem(p, { kind: 'note', title: 'Kept', body: { t: 'stays' } });
  const before = s.verifyAudit().rows;
  assert.equal(s.setArchived(p, true), true);
  assert.equal(s.listProjects()[0].archived, 1);
  assert.equal(s.listItems(p).length, 1, 'items stay readable');
  assert.throws(() => s.saveItem(p, { kind: 'note', title: 'New', body: {} }), /archived/);
  assert.throws(() => s.recordApproval({ projectId: p, action: 'x.y', text: 't', decision: 'approve' }), /archived/);
  assert.throws(() => s.setArchived(p, true), /already archived/);
  assert.equal(s.setArchived(p, false), true);
  assert.equal(s.listProjects()[0].archived, 0);
  assert.throws(() => s.setArchived(p, false), /not archived/);
  s.saveItem(p, { kind: 'note', title: 'After restore', body: {} });
  const actions = s.listAudit().map((r) => r.action);
  assert.deepEqual(actions.slice(0, 3), ['item.save', 'project.restore', 'project.archive']);
  assert.equal(s.verifyAudit().rows, before + 3);
  assert.equal(s.verifyAudit().ok, true);
});

test('archive refuses an unknown project and a value that is not true or false', () => {
  const s = fresh();
  const p = s.createProject('Invented');
  assert.throws(() => s.setArchived('missing', true), /Unknown project/);
  assert.throws(() => s.setArchived(p, 'yes'), /true or false/);
  assert.throws(() => s.setArchived(p, 1), /true or false/);
  assert.equal(s.listProjects()[0].archived, 0);
  assert.equal(s.listAudit().length, 1, 'only the create record');
});
