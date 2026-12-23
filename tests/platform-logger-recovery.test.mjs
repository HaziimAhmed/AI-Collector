// Logger (JSON lines, rotation, redaction, never throws) and the read-only recovery report.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../src/store/store.mjs';
import { projects, agents, tasks, permissions, campaign, recovery, createLogger } from '../src/platform/index.mjs';

const dirs = [];
const tmp = () => { const d = mkdtempSync(path.join(tmpdir(), 'platform-log-')); dirs.push(d); return d; };
test.after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

test('logger writes one JSON object per line', () => {
  const dir = tmp();
  const log = createLogger({ dir, now: () => '2026-12-14T09:00:00.000Z' });
  assert.equal(log.info('project.created', { name: 'Invented' }), true);
  log.warn('slow', { ms: 5 });
  log.debug('hidden at the default level');
  const lines = readFileSync(log.file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => [l.level, l.event]), [['info', 'project.created'], ['warn', 'slow']]);
  assert.equal(lines[0].at, '2026-12-14T09:00:00.000Z');
  assert.equal(lines[0].data.name, 'Invented');
});

test('logger hides secrets, emails, phone numbers and key-like fields', () => {
  const dir = tmp();
  const log = createLogger({ dir });
  log.error('failed', {
    note: 'key sk-INVENTEDTESTVALUE0000 and Bearer abcdefghijklmnop1234 sent to a@b.org call 01001234567',
    apiKey: 'test-key-not-real-0001', nested: { password: 'invented-pass', token: 'x', fine: 'ok' },
    line: 'password=hunter2 api_key: abc123',
    blob: 'A'.repeat(40), path: 'C:\\Users\\someone\\file.txt',
    err: new Error('failed for a@b.org'),
  });
  const text = readFileSync(log.file, 'utf8');
  for (const leak of ['sk-INVENTEDTESTVALUE0000', 'abcdefghijklmnop1234', 'a@b.org', '01001234567', 'test-key-not-real-0001', 'invented-pass', 'hunter2', 'abc123', 'A'.repeat(40), 'someone']) {
    assert.ok(!text.includes(leak), `leaked ${leak}`);
  }
  assert.equal(JSON.parse(text).data.nested.fine, 'ok');
  assert.ok(!text.includes('"stack"'));
});

test('logger rotates by size and keeps a fixed number of files', () => {
  const dir = tmp();
  const log = createLogger({ dir, maxBytes: 400, maxFiles: 3 });
  for (let n = 0; n < 60; n += 1) log.info('event', { n, filler: 'word '.repeat(5) });
  const files = readdirSync(dir).sort();
  assert.deepEqual(files, ['platform.log', 'platform.log.1', 'platform.log.2']);
  for (const f of files) assert.ok(statSync(path.join(dir, f)).size <= 400, f);
  const last = readFileSync(path.join(dir, 'platform.log'), 'utf8').trim().split('\n').pop();
  assert.equal(JSON.parse(last).data.n, 59); // the newest line is in the current file
});

test('logger never throws', () => {
  const dir = tmp();
  const blocker = path.join(dir, 'a-file');
  writeFileSync(blocker, 'x');
  const broken = createLogger({ dir: path.join(blocker, 'inside') }); // a folder cannot be made under a file
  assert.equal(broken.info('x', {}), false);
  const none = createLogger({});
  assert.equal(none.info('x'), false);
  const circular = {}; circular.self = circular;
  const log = createLogger({ dir });
  assert.doesNotThrow(() => log.info('loop', circular));
  assert.doesNotThrow(() => log.info('big', { n: 10n }));
  assert.doesNotThrow(() => log.log('nonsense', 'x'));
  assert.doesNotThrow(() => log.info(undefined, undefined));
});

function world() {
  const s = openStore(':memory:');
  const p = projects.create(s, 'Invented project');
  return { s, p };
}
const cfg = { budget: { amount: 50, currency: 'EGP' }, durationDays: 2, totalSpendLimit: 100, channels: ['meta'], audience: 'Invented audience', creativeRefs: [] };

test('recovery: a clean store reports no problems', () => {
  const { s, p } = world();
  const a = agents.register(s, { projectId: p, name: 'A', role: 'r', department: 'd' });
  tasks.create(s, { projectId: p, title: 'T', agentId: a });
  const id = campaign.createCampaign(s, { projectId: p, name: 'C', brief: {} });
  campaign.configure(s, id, cfg);
  campaign.submitForReview(s, id);
  permissions.setAllowed(s, p, 'meta', true);
  campaign.launch(s, { campaignId: id, approvalId: campaign.approveLaunch(s, id) });
  const report = recovery.checkConsistency(s);
  assert.equal(report.ok, true);
  assert.deepEqual(report.issues, []);
  assert.deepEqual(report.counts, { projects: 1, tasks: 1, campaigns: 1, agents: 1 });
  s.close();
});

test('recovery: finds orphan tasks and impossible campaigns, suggests fixes, deletes nothing', () => {
  const { s, p } = world();
  const db = s._db;
  const a = agents.register(s, { projectId: p, name: 'A', role: 'r', department: 'd' });
  tasks.create(s, { projectId: p, title: 'Fine', agentId: a });
  // break the rules on purpose, with the safety net off
  db.exec('PRAGMA foreign_keys = OFF');
  db.prepare("INSERT INTO tasks(id, project_id, title, status, priority, created_at, updated_at) VALUES ('t-orphan', 'gone', 'Orphan', 'todo', 'normal', 't', 't')").run();
  db.prepare("INSERT INTO tasks(id, project_id, title, agent_id, status, priority, created_at, updated_at) VALUES ('t-noagent', ?, 'No agent', 'gone', 'todo', 'normal', 't', 't')").run(p);
  const camp = (id, stage, config, hash, version = 1) => db.prepare('INSERT INTO campaigns(id, project_id, name, stage, brief_json, config_json, version, review_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, p, id, stage, '{}', JSON.stringify(config), version, hash, 't', 't');
  camp('c-review-nohash', 'review', cfg, null);
  camp('c-review-badhash', 'review', cfg, 'f'.repeat(64));
  camp('c-launched-norecord', 'launched-mock', cfg, null);
  camp('c-launch-stage', 'launch', cfg, null);
  camp('c-configure-empty', 'configure', {}, null);
  camp('c-stale-hash', 'configure', cfg, 'a'.repeat(64));
  db.exec('PRAGMA foreign_keys = ON');
  const counts = () => ['tasks', 'campaigns', 'agents', 'audit'].map((t) => db.prepare(`SELECT count(*) AS n FROM ${t}`).get().n);
  const before = counts();
  const report = recovery.checkConsistency(s);
  assert.deepEqual(counts(), before); // read-only
  assert.equal(report.ok, false);
  assert.equal(report.readOnly, true);
  const found = (code, id) => report.issues.some((i) => i.code === code && i.subject.id === id);
  assert.ok(found('task_orphan_project', 't-orphan'));
  assert.ok(found('task_orphan_agent', 't-noagent'));
  assert.ok(found('campaign_missing_hash', 'c-review-nohash'));
  assert.ok(found('campaign_hash_mismatch', 'c-review-badhash'));
  assert.ok(found('campaign_missing_launch_record', 'c-launched-norecord'));
  assert.ok(found('campaign_impossible_stage', 'c-launch-stage'));
  assert.ok(found('campaign_impossible_stage', 'c-configure-empty'));
  assert.ok(found('campaign_stale_hash', 'c-stale-hash'));
  assert.ok(!report.issues.some((i) => i.subject.id !== 'c-launch-stage' && i.subject.type === 'task' && i.severity === 'error' && i.subject.id === 'Fine'));
  for (const i of report.issues) { assert.ok(i.message && i.suggestion); assert.ok(!/delet/i.test(i.suggestion) || /ask support/i.test(i.suggestion)); }
  s.close();
});

test('recovery: reports a retired agent with open work, and a launch record without a launch', () => {
  const { s, p } = world();
  const a = agents.register(s, { projectId: p, name: 'A', role: 'r', department: 'd' });
  const t = tasks.create(s, { projectId: p, title: 'Open', agentId: a });
  s._db.prepare("UPDATE agents SET status = 'retired' WHERE id = ?").run(a);
  const id = campaign.createCampaign(s, { projectId: p, name: 'C', brief: {} });
  s._db.prepare("INSERT INTO mock_launches(id, campaign_id, project_id, approval_id, launched_at, summary_json) VALUES ('m1', ?, ?, 'x', 't', '{}')").run(id, p);
  const report = recovery.checkConsistency(s);
  assert.ok(report.issues.some((i) => i.code === 'task_retired_agent' && i.subject.id === t && i.severity === 'warning'));
  assert.ok(report.issues.some((i) => i.code === 'campaign_unexpected_launch_record' && i.subject.id === id));
  s.close();
});

test('recovery: reports a broken audit chain', () => {
  const dir = tmp();
  const s = openStore(path.join(dir, 'x.db'));
  projects.create(s, 'Invented');
  s._db.exec('DROP TRIGGER audit_no_update');
  s._db.exec("UPDATE audit SET action = 'forged' WHERE seq = 1");
  const report = recovery.checkConsistency(s);
  assert.ok(report.issues.some((i) => i.code === 'audit_chain_broken'));
  assert.equal(report.ok, false);
  s.close();
  assert.ok(existsSync(path.join(dir, 'x.db')));
});
