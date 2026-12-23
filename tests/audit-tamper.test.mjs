// Audit chain: every kind of tampering the chain can and cannot see (QA gap tests, invented data only).
// The store test covers one case (an edited actor). These cover the rest, and they also
// PIN the known limits, so nobody believes the chain does more than it does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore, openChecked } from '../src/store/store.mjs';

let clock = 0;
const now = () => new Date(Date.UTC(2026, 11, 12, 10, 0, clock++)).toISOString();
const sha = (t) => createHash('sha256').update(t).digest('hex');
// Same stable JSON as the store (sorted keys), so a forged record can be signed correctly.
const canonical = (value) => JSON.stringify(value, (_k, v) => (
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));

/** A store with 5 audit records (seq 1 to 5), triggers dropped so the test can play the intruder. */
function tampered() {
  const s = openStore(':memory:', { now });
  const p = s.createProject('Invented tamper project'); //            seq 1
  s.saveItem(p, { kind: 'note', title: 'Note one', body: { n: 1 } }); // seq 2
  s.saveItem(p, { kind: 'note', title: 'Note two', body: { n: 2 } }); // seq 3
  s.recordApproval({ projectId: p, action: 'recommendation.stop', text: 'STOP invented set', limits: {}, decision: 'approve' }); // seq 4
  s.audit('owner', 'store.backup', null, { file: 'x.db' });           // seq 5
  assert.deepEqual(s.verifyAudit(), { ok: true, rows: 5, brokenAt: null });
  s._db.exec('DROP TRIGGER audit_no_update');
  s._db.exec('DROP TRIGGER audit_no_delete');
  return s;
}

for (const [column, value] of [['at', '2026-01-01T00:00:00.000Z'], ['actor', 'intruder'], ['action', 'item.forged'], ['project_id', 'other-project'], ['detail_json', '{"title":"Edited"}']]) {
  test(`editing ${column} of a middle record is found at that record`, () => {
    const s = tampered();
    s._db.prepare(`UPDATE audit SET ${column} = ? WHERE seq = 3`).run(value);
    assert.deepEqual(s.verifyAudit(), { ok: false, rows: 5, brokenAt: 3 });
  });
}

test('editing only the hash, or only the previous hash, of a record is found', () => {
  let s = tampered();
  s._db.prepare("UPDATE audit SET hash = ? WHERE seq = 4").run('0'.repeat(64));
  assert.equal(s.verifyAudit().brokenAt, 4);
  s = tampered();
  s._db.prepare("UPDATE audit SET prev_hash = ? WHERE seq = 4").run('0'.repeat(64));
  assert.equal(s.verifyAudit().brokenAt, 4);
});

test('deleting a record from the middle, or the first one, leaves a gap that is found at the next record', () => {
  let s = tampered();
  s._db.exec('DELETE FROM audit WHERE seq = 3');
  assert.deepEqual(s.verifyAudit(), { ok: false, rows: 4, brokenAt: 4 });
  s = tampered();
  s._db.exec('DELETE FROM audit WHERE seq = 1');
  assert.deepEqual(s.verifyAudit(), { ok: false, rows: 4, brokenAt: 2 });
});

test('swapping the order of two records is found', () => {
  const s = tampered();
  s._db.exec('UPDATE audit SET seq = 99 WHERE seq = 2');
  s._db.exec('UPDATE audit SET seq = 2 WHERE seq = 3');
  s._db.exec('UPDATE audit SET seq = 3 WHERE seq = 99');
  assert.equal(s.verifyAudit().ok, false);
});

test('a record inserted into the middle is found, even when its own hash is right', () => {
  const s = tampered();
  const row = { at: '2026-12-12T10:00:00.000Z', actor: 'intruder', action: 'approval.approve', projectId: null, detail: { id: 'x' } };
  const prev = s._db.prepare('SELECT hash FROM audit WHERE seq = 2').get().hash;
  s._db.prepare('INSERT INTO audit(seq, at, actor, action, project_id, detail_json, prev_hash, hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(25, row.at, row.actor, row.action, null, canonical(row.detail), prev, sha(prev + canonical(row)));
  // seq 25 sorts last, so the chain continues from seq 5, not from seq 2: found at the forged record.
  assert.deepEqual(s.verifyAudit(), { ok: false, rows: 6, brokenAt: 25 });
});

test('a damaged detail that is not JSON does not crash the check: the store refuses to open', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'audit-tamper-'));
  try {
    const file = path.join(dir, 'collector.db');
    const s = openStore(file, { now });
    s.createProject('Invented');
    s._db.exec('DROP TRIGGER audit_no_update');
    s._db.exec("UPDATE audit SET detail_json = 'not json' WHERE seq = 1");
    s.close();
    assert.throws(() => openChecked(file, { now }), (e) => e instanceof Error);
  } finally {
    // Fixed (qa F1): openChecked closes the file even when the check itself throws, so the clean-up must succeed.
    rmSync(dir, { recursive: true, force: true });
  }
});

test('openChecked refuses every found tampering on a real file, and still opens an untouched copy', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'audit-tamper-'));
  try {
    const file = path.join(dir, 'collector.db');
    const s = openStore(file, { now });
    const p = s.createProject('Invented');
    s.saveItem(p, { kind: 'note', title: 'Kept', body: {} });
    s.audit('owner', 'store.backup', null, {});
    const clean = s.backupTo(path.join(dir, 'clean.db'));
    s._db.exec('DROP TRIGGER audit_no_delete');
    s._db.exec('DELETE FROM audit WHERE seq = 2');
    s.close();
    assert.throws(() => openChecked(file, { now }), /audit chain is broken at record 3/);
    const again = openChecked(clean, { now });
    assert.equal(again.verifyAudit().rows, 3);
    again.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the triggers still stop the app itself from editing or deleting audit rows', () => {
  const s = openStore(':memory:', { now });
  s.createProject('Invented');
  assert.throws(() => s._db.exec("UPDATE audit SET actor = 'x'"), /append-only/);
  assert.throws(() => s._db.exec('DELETE FROM audit'), /append-only/);
  // Appending is allowed by the table (the app does it), so a forged append is only caught by the chain.
  s._db.exec("INSERT INTO audit(at, actor, action, detail_json, prev_hash, hash) VALUES ('t','a','b','{}','genesis','h')");
  assert.equal(s.verifyAudit().ok, false);
});

// ---- KNOWN LIMITS (pinned on purpose). The chain has no secret key and no outside anchor. ----
test('LIMIT: deleting the newest records is not detected (the chain simply gets shorter)', () => {
  const s = tampered();
  s._db.exec('DELETE FROM audit WHERE seq > 3');
  assert.deepEqual(s.verifyAudit(), { ok: true, rows: 3, brokenAt: null });
});

test('LIMIT: someone who recomputes every hash after an edit is not detected', () => {
  const s = tampered();
  s._db.exec("UPDATE audit SET actor = 'someone-else' WHERE seq = 2");
  let prev = 'genesis';
  for (const r of s._db.prepare('SELECT * FROM audit ORDER BY seq').all()) {
    const row = { at: r.at, actor: r.actor, action: r.action, projectId: r.project_id, detail: JSON.parse(r.detail_json) };
    const hash = sha(prev + canonical(row));
    s._db.prepare('UPDATE audit SET prev_hash = ?, hash = ? WHERE seq = ?').run(prev, hash, r.seq);
    prev = hash;
  }
  assert.deepEqual(s.verifyAudit(), { ok: true, rows: 5, brokenAt: null });
});

test('LIMIT: emptying the whole audit table is not detected (an empty chain is valid)', () => {
  const s = tampered();
  s._db.exec('DELETE FROM audit');
  assert.deepEqual(s.verifyAudit(), { ok: true, rows: 0, brokenAt: null });
});
