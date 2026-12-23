// Local storage behind the bridge, using Node's built-in SQLite.
// Design: docs/plans/local-persistence.md.
//
// Guarantees:
//   - every project row carries project_id; reads are always scoped to one project
//   - approvals are single-use records of one exact text (stored as a hash)
//   - the audit table is append-only (triggers) and hash-chained
//   - nothing is saved unless a caller saves it explicitly; text passes redact()

import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { redact } from '../intel/safe.mjs';

// Schema 2 (2026-12): adds agents, tasks, campaigns, publishing permissions, project
// connections and the mock launch record. A schema-1 file is upgraded when it is opened.
export const SCHEMA_VERSION = 2;
export const AGENT_STATUSES = ['idle', 'active', 'paused', 'error', 'retired'];
export const TASK_STATUSES = ['todo', 'in_progress', 'blocked', 'review', 'done'];
export const TASK_PRIORITIES = ['low', 'normal', 'high'];
export const CAMPAIGN_STAGES = ['create', 'configure', 'review', 'edit', 'launch', 'launched-mock', 'cancelled'];
const KINDS = ['report', 'note', 'template'];
const sha = (text) => createHash('sha256').update(text).digest('hex');

// Stable JSON: sorted keys, so the same data always gives the same hash.
export const canonical = (value) => JSON.stringify(value, (_key, v) => (
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));

const SCHEMA_V1 = `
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

// The part of schema 2 that is new. Plain CREATE TABLE (not IF NOT EXISTS) on purpose: if a
// table with the same name is already there, the upgrade must fail loudly and change nothing.
const SCHEMA_V2 = `
ALTER TABLE projects ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN updated_at TEXT;
CREATE TABLE agents (
  id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  role TEXT NOT NULL CHECK (length(role) BETWEEN 1 AND 120),
  department TEXT NOT NULL CHECK (length(department) BETWEEN 1 AND 120),
  status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'active', 'paused', 'error', 'retired')),
  config_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
CREATE TABLE tasks (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200), description TEXT NOT NULL DEFAULT '',
  agent_id TEXT REFERENCES agents(id), assignee TEXT,
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'blocked', 'review', 'done')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  due_date TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  CHECK (agent_id IS NULL OR assignee IS NULL)) STRICT;
CREATE INDEX tasks_by_project ON tasks(project_id, status);
CREATE TABLE campaigns (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  stage TEXT NOT NULL CHECK (stage IN ('create', 'configure', 'review', 'edit', 'launch', 'launched-mock', 'cancelled')),
  brief_json TEXT NOT NULL, config_json TEXT NOT NULL, version INTEGER NOT NULL CHECK (version >= 1),
  review_hash TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
CREATE INDEX campaigns_by_project ON campaigns(project_id);
CREATE TABLE publishing_permissions (
  project_id TEXT NOT NULL REFERENCES projects(id), channel TEXT NOT NULL,
  allowed INTEGER NOT NULL DEFAULT 0 CHECK (allowed IN (0, 1)), decided_at TEXT NOT NULL,
  PRIMARY KEY (project_id, channel)) STRICT;
CREATE TABLE project_connections (
  project_id TEXT NOT NULL REFERENCES projects(id), service_id TEXT NOT NULL,
  linked INTEGER NOT NULL CHECK (linked IN (0, 1)), updated_at TEXT NOT NULL,
  PRIMARY KEY (project_id, service_id)) STRICT;
CREATE TABLE mock_launches (
  id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL UNIQUE REFERENCES campaigns(id),
  project_id TEXT NOT NULL REFERENCES projects(id), approval_id TEXT NOT NULL,
  launched_at TEXT NOT NULL, summary_json TEXT NOT NULL) STRICT;
`;

export class StoreError extends Error {}

// Makes a copy of a schema-1 file before it is upgraded, and checks the copy is good.
function makeVerifiedBackup(db, file) {
  let target = `${file}.pre-schema2.bak`;
  for (let n = 2; existsSync(target); n += 1) target = `${file}.pre-schema2-${n}.bak`;
  db.prepare('VACUUM INTO ?').run(target);
  let copy;
  try {
    copy = new DatabaseSync(target);
    const count = (handle, table) => handle.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
    const ok = copy.prepare('PRAGMA integrity_check').get().integrity_check === 'ok'
      && ['projects', 'project_items', 'approvals', 'audit'].every((t) => count(copy, t) === count(db, t));
    if (!ok) throw new StoreError('The safety copy made before the upgrade did not check out.');
  } catch (error) {
    try { copy?.close(); } catch { /* already closed */ }
    rmSync(target, { force: true });
    throw error instanceof StoreError ? error : new StoreError('The safety copy made before the upgrade could not be checked.');
  }
  copy.close();
  return target;
}

const checkDay = (day) => {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new StoreError('A day must look like 2026-12-13.');
};

export function openStore(file = ':memory:', { now = () => new Date().toISOString() } = {}) {
  const db = new DatabaseSync(file);
  let upgradeFrom1 = false;
  try {
    db.exec('PRAGMA foreign_keys = ON;');
    if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
    const hasMeta = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'").get();
    const found = hasMeta ? db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() : undefined;
    if (!hasMeta) {
      // A new file: build the newest schema in one step.
      db.exec('BEGIN IMMEDIATE');
      try {
        db.exec(SCHEMA_V1);
        db.exec(SCHEMA_V2);
        db.prepare('INSERT INTO meta(key, value) VALUES (?, ?)').run('schema_version', String(SCHEMA_VERSION));
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    } else if (!found || Number(found.value) === 1) {
      // An older file: make sure the old tables exist, then upgrade it below.
      db.exec(SCHEMA_V1);
      upgradeFrom1 = true;
    }
    // A file with schema 2 is left alone. A file from a newer version is left alone too:
    // openChecked refuses it.
  } catch (error) {
    db.close(); // a file that is not a database must not stay open (Windows could not move or delete it)
    throw error;
  }

  // Nested calls use savepoints, so a bigger action (such as a campaign launch) can group
  // several store methods into one all-or-nothing step.
  let depth = 0;
  const tx = (fn) => {
    if (depth > 0) {
      const name = `sp${depth}`;
      db.exec(`SAVEPOINT ${name}`);
      depth += 1;
      try { const out = fn(); db.exec(`RELEASE ${name}`); return out; } catch (error) {
        db.exec(`ROLLBACK TO ${name}`); db.exec(`RELEASE ${name}`); throw error;
      } finally { depth -= 1; }
    }
    db.exec('BEGIN IMMEDIATE');
    depth = 1;
    try { const out = fn(); db.exec('COMMIT'); return out; } catch (error) { db.exec('ROLLBACK'); throw error; } finally { depth = 0; }
  };

  function audit(actor, action, projectId = null, detail = {}) {
    const last = db.prepare('SELECT hash FROM audit ORDER BY seq DESC LIMIT 1').get();
    const prev = last?.hash ?? 'genesis';
    const row = { at: now(), actor, action, projectId, detail: JSON.parse(redact(canonical(detail))) };
    const hash = sha(prev + canonical(row));
    db.prepare('INSERT INTO audit(at, actor, action, project_id, detail_json, prev_hash, hash) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(row.at, actor, action, projectId, canonical(row.detail), prev, hash);
    return hash;
  }

  const requireProject = (projectId) => {
    if (!db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId)) throw new StoreError('Unknown project.');
  };
  // An archived project can still be read, but nothing new is written into it.
  const requireActive = (projectId) => {
    const row = db.prepare('SELECT archived FROM projects WHERE id = ?').get(projectId);
    if (!row) throw new StoreError('Unknown project.');
    if (row.archived === 1) throw new StoreError('The project is archived. Restore it first.');
  };

  // Upgrade from schema 1: safety copy first, then ONE all-or-nothing step. If anything goes
  // wrong the file keeps its old content, the store is closed, and the owner gets a clear error.
  if (upgradeFrom1) {
    let backup;
    try {
      backup = makeVerifiedBackup(db, file);
      tx(() => {
        db.exec(SCHEMA_V2);
        db.prepare('INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('schema_version', String(SCHEMA_VERSION));
        audit('system', 'store.migrated', null, { from: 1, to: SCHEMA_VERSION, backup: path.basename(backup) });
      });
    } catch (error) {
      try { db.close(); } catch { /* already closed */ }
      throw new StoreError(`The upgrade to schema ${SCHEMA_VERSION} did not work, so the file was left as it was${backup ? ` (a safety copy is at ${backup})` : ''}. Reason: ${error.message}`);
    }
  }

  const needText = (value, label, max) => {
    if (typeof value !== 'string' || value.length < 1 || value.length > max) throw new StoreError(`${label} must be text of 1 to ${max} characters.`);
    return value;
  };
  const parse = (json) => JSON.parse(json);
  const agentRow = (r) => (r ? { id: r.id, projectId: r.project_id, name: r.name, role: r.role, department: r.department, status: r.status, config: parse(r.config_json), createdAt: r.created_at, updatedAt: r.updated_at } : null);
  const taskRow = (r) => (r ? { id: r.id, projectId: r.project_id, title: r.title, description: r.description, agentId: r.agent_id, assignee: r.assignee, status: r.status, priority: r.priority, dueDate: r.due_date, createdAt: r.created_at, updatedAt: r.updated_at } : null);
  const campaignRow = (r) => (r ? { id: r.id, projectId: r.project_id, name: r.name, stage: r.stage, brief: parse(r.brief_json), config: parse(r.config_json), version: r.version, reviewHash: r.review_hash, createdAt: r.created_at, updatedAt: r.updated_at } : null);

  return {
    now,
    transaction: tx,
    schemaVersion: () => Number(db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get().value),

    // ---- projects (schema 2: description) ----
    getProject(projectId) {
      const r = db.prepare('SELECT id, name, description, created_at, updated_at, archived FROM projects WHERE id = ?').get(projectId);
      return r ? { id: r.id, name: r.name, description: r.description, createdAt: r.created_at, updatedAt: r.updated_at, archived: r.archived } : null;
    },
    updateProject(projectId, { name, description }, actor = 'owner') {
      requireActive(projectId);
      const before = db.prepare('SELECT name, description FROM projects WHERE id = ?').get(projectId);
      const next = { name: name ?? before.name, description: description ?? before.description };
      needText(next.name, 'A project name', 120);
      if (typeof next.description !== 'string' || next.description.length > 2000) throw new StoreError('A description must be text of up to 2000 characters.');
      tx(() => {
        db.prepare('UPDATE projects SET name = ?, description = ?, updated_at = ? WHERE id = ?').run(next.name, next.description, now(), projectId);
        audit(actor, 'project.update', projectId, { name: next.name, nameChanged: next.name !== before.name, descriptionChanged: next.description !== before.description });
      });
      return true;
    },

    // ---- agents ----
    insertAgent({ projectId = null, name, role, department, config = {} }, actor = 'owner') {
      if (projectId) requireActive(projectId);
      const id = randomUUID();
      tx(() => {
        db.prepare('INSERT INTO agents(id, project_id, name, role, department, status, config_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(id, projectId, name, role, department, 'idle', canonical(config), now(), now());
        audit(actor, 'agent.register', projectId, { id, name, role, department });
      });
      return id;
    },
    getAgent: (id) => agentRow(db.prepare('SELECT * FROM agents WHERE id = ?').get(id)),
    // With a project: that project's agents plus the shared ones (no project). Without: all.
    listAgents({ projectId = null, includeRetired = false } = {}) {
      const rows = projectId
        ? db.prepare('SELECT * FROM agents WHERE project_id = ? OR project_id IS NULL ORDER BY created_at, id').all(projectId)
        : db.prepare('SELECT * FROM agents ORDER BY created_at, id').all();
      return rows.map(agentRow).filter((a) => includeRetired || a.status !== 'retired');
    },
    // patch may hold name, role, department, status, config. `action` is the audit name.
    updateAgent(id, patch, actor = 'owner', action = 'agent.update', detail = {}) {
      const row = db.prepare('SELECT * FROM agents WHERE id = ?').get(id);
      if (!row) throw new StoreError('Unknown agent.');
      if (row.project_id) requireActive(row.project_id);
      const next = {
        name: patch.name ?? row.name, role: patch.role ?? row.role, department: patch.department ?? row.department,
        status: patch.status ?? row.status, config_json: patch.config !== undefined ? canonical(patch.config) : row.config_json,
      };
      tx(() => {
        db.prepare('UPDATE agents SET name = ?, role = ?, department = ?, status = ?, config_json = ?, updated_at = ? WHERE id = ?')
          .run(next.name, next.role, next.department, next.status, next.config_json, now(), id);
        audit(actor, action, row.project_id, { id, name: next.name, ...detail });
      });
      return true;
    },

    // ---- tasks ----
    insertTask({ projectId, title, description = '', agentId = null, assignee = null, priority = 'normal', dueDate = null }, actor = 'owner') {
      requireActive(projectId);
      const id = randomUUID();
      tx(() => {
        db.prepare('INSERT INTO tasks(id, project_id, title, description, agent_id, assignee, status, priority, due_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(id, projectId, title, description, agentId, assignee, 'todo', priority, dueDate, now(), now());
        audit(actor, 'task.create', projectId, { id, title, priority });
      });
      return id;
    },
    getTask: (id) => taskRow(db.prepare('SELECT * FROM tasks WHERE id = ?').get(id)),
    listTasks({ projectId, status, agentId, assignee, priority } = {}) {
      const where = []; const args = [];
      for (const [column, value] of [['project_id', projectId], ['status', status], ['agent_id', agentId], ['assignee', assignee], ['priority', priority]]) {
        if (value !== undefined && value !== null) { where.push(`${column} = ?`); args.push(value); }
      }
      const sql = `SELECT * FROM tasks${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at, id`;
      return db.prepare(sql).all(...args).map(taskRow);
    },
    taskCounts(projectId) {
      requireProject(projectId);
      const counts = Object.fromEntries(TASK_STATUSES.map((s) => [s, 0]));
      for (const r of db.prepare('SELECT status, count(*) AS n FROM tasks WHERE project_id = ? GROUP BY status').all(projectId)) counts[r.status] = r.n;
      return counts;
    },
    // patch may hold status, agentId, assignee, title, description, priority, dueDate.
    updateTask(id, patch, actor = 'owner', action = 'task.update', detail = {}) {
      const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
      if (!row) throw new StoreError('Unknown task.');
      requireActive(row.project_id);
      const has = (k) => Object.hasOwn(patch, k);
      const next = {
        title: has('title') ? patch.title : row.title, description: has('description') ? patch.description : row.description,
        agent_id: has('agentId') ? patch.agentId : row.agent_id, assignee: has('assignee') ? patch.assignee : row.assignee,
        status: has('status') ? patch.status : row.status, priority: has('priority') ? patch.priority : row.priority,
        due_date: has('dueDate') ? patch.dueDate : row.due_date,
      };
      tx(() => {
        db.prepare('UPDATE tasks SET title = ?, description = ?, agent_id = ?, assignee = ?, status = ?, priority = ?, due_date = ?, updated_at = ? WHERE id = ?')
          .run(next.title, next.description, next.agent_id, next.assignee, next.status, next.priority, next.due_date, now(), id);
        audit(actor, action, row.project_id, { id, title: next.title, ...detail });
      });
      return true;
    },

    // ---- campaigns ----
    insertCampaign({ projectId, name, brief = {} }, actor = 'owner') {
      requireActive(projectId);
      const id = randomUUID();
      tx(() => {
        db.prepare('INSERT INTO campaigns(id, project_id, name, stage, brief_json, config_json, version, review_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(id, projectId, name, 'create', canonical(brief), '{}', 1, null, now(), now());
        audit(actor, 'campaign.create', projectId, { id, name, stage: 'create', version: 1 });
      });
      return id;
    },
    getCampaign: (id) => campaignRow(db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id)),
    listCampaigns({ projectId } = {}) {
      const rows = projectId
        ? db.prepare('SELECT * FROM campaigns WHERE project_id = ? ORDER BY created_at, id').all(projectId)
        : db.prepare('SELECT * FROM campaigns ORDER BY created_at, id').all();
      return rows.map(campaignRow);
    },
    // patch may hold name, stage, brief, config, version, reviewHash (null clears it).
    updateCampaign(id, patch, actor = 'owner', action = 'campaign.update', detail = {}) {
      const row = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id);
      if (!row) throw new StoreError('Unknown campaign.');
      requireActive(row.project_id);
      const has = (k) => Object.hasOwn(patch, k);
      const next = {
        name: has('name') ? patch.name : row.name, stage: has('stage') ? patch.stage : row.stage,
        brief_json: has('brief') ? canonical(patch.brief) : row.brief_json, config_json: has('config') ? canonical(patch.config) : row.config_json,
        version: has('version') ? patch.version : row.version, review_hash: has('reviewHash') ? patch.reviewHash : row.review_hash,
      };
      tx(() => {
        db.prepare('UPDATE campaigns SET name = ?, stage = ?, brief_json = ?, config_json = ?, version = ?, review_hash = ?, updated_at = ? WHERE id = ?')
          .run(next.name, next.stage, next.brief_json, next.config_json, next.version, next.review_hash, now(), id);
        audit(actor, action, row.project_id, { id, name: next.name, stage: next.stage, version: next.version, ...detail });
      });
      return true;
    },
    insertMockLaunch({ campaignId, approvalId, summary = {} }, actor = 'system') {
      const campaign = db.prepare('SELECT project_id FROM campaigns WHERE id = ?').get(campaignId);
      if (!campaign) throw new StoreError('Unknown campaign.');
      const id = randomUUID();
      tx(() => {
        db.prepare('INSERT INTO mock_launches(id, campaign_id, project_id, approval_id, launched_at, summary_json) VALUES (?, ?, ?, ?, ?, ?)')
          .run(id, campaignId, campaign.project_id, approvalId, now(), canonical(summary));
        audit(actor, 'campaign.mock-launch-recorded', campaign.project_id, { id, campaignId });
      });
      return id;
    },
    getMockLaunch(campaignId) {
      const r = db.prepare('SELECT * FROM mock_launches WHERE campaign_id = ?').get(campaignId);
      return r ? { id: r.id, campaignId: r.campaign_id, projectId: r.project_id, approvalId: r.approval_id, launchedAt: r.launched_at, summary: parse(r.summary_json) } : null;
    },

    // ---- publishing permissions (nothing is allowed until the owner says so) ----
    setPublishingPermission(projectId, channel, allowed, actor = 'owner') {
      requireActive(projectId);
      needText(channel, 'A channel', 40);
      if (typeof allowed !== 'boolean') throw new StoreError('allowed must be true or false.');
      tx(() => {
        const before = db.prepare('SELECT allowed FROM publishing_permissions WHERE project_id = ? AND channel = ?').get(projectId, channel);
        db.prepare('INSERT INTO publishing_permissions(project_id, channel, allowed, decided_at) VALUES (?, ?, ?, ?) ON CONFLICT(project_id, channel) DO UPDATE SET allowed = excluded.allowed, decided_at = excluded.decided_at')
          .run(projectId, channel, allowed ? 1 : 0, now());
        audit(actor, 'permission.set', projectId, { channel, allowed, was: before ? before.allowed === 1 : false });
      });
      return true;
    },
    getPublishingPermission(projectId, channel) {
      const r = db.prepare('SELECT allowed FROM publishing_permissions WHERE project_id = ? AND channel = ?').get(projectId, channel);
      return r ? r.allowed === 1 : false; // no record means NO
    },
    listPublishingPermissions(projectId) {
      requireProject(projectId);
      return db.prepare('SELECT channel, allowed, decided_at FROM publishing_permissions WHERE project_id = ? ORDER BY channel').all(projectId)
        .map((r) => ({ channel: r.channel, allowed: r.allowed === 1, decidedAt: r.decided_at }));
    },

    // ---- which connected tools a project uses (links only, never keys) ----
    setProjectConnection(projectId, serviceId, linked, actor = 'owner') {
      requireActive(projectId);
      needText(serviceId, 'A service id', 64);
      if (typeof linked !== 'boolean') throw new StoreError('linked must be true or false.');
      tx(() => {
        db.prepare('INSERT INTO project_connections(project_id, service_id, linked, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(project_id, service_id) DO UPDATE SET linked = excluded.linked, updated_at = excluded.updated_at')
          .run(projectId, serviceId, linked ? 1 : 0, now());
        audit(actor, linked ? 'connection.link' : 'connection.unlink', projectId, { serviceId });
      });
      return true;
    },
    listProjectConnections(projectId, { includeUnlinked = false } = {}) {
      requireProject(projectId);
      return db.prepare('SELECT service_id, linked, updated_at FROM project_connections WHERE project_id = ? ORDER BY service_id').all(projectId)
        .map((r) => ({ serviceId: r.service_id, linked: r.linked === 1, updatedAt: r.updated_at }))
        .filter((c) => includeUnlinked || c.linked);
    },

    getApproval(id) {
      const r = db.prepare('SELECT * FROM approvals WHERE id = ?').get(id);
      return r ? { id: r.id, projectId: r.project_id, action: r.action, textHash: r.text_hash, limits: parse(r.limits_json), decision: r.decision, decidedAt: r.decided_at, usedAt: r.used_at } : null;
    },

    createProject(name, actor = 'owner') {
      if (typeof name !== 'string' || redact(name) !== name) throw new StoreError('A project name must be plain text with no personal data.');
      const id = randomUUID();
      tx(() => {
        db.prepare('INSERT INTO projects(id, name, created_at) VALUES (?, ?, ?)').run(id, name, now());
        audit(actor, 'project.create', id, { name });
      });
      return id;
    },

    listProjects: () => db.prepare('SELECT id, name, created_at AS createdAt, archived FROM projects ORDER BY created_at').all(),

    // Archive hides a project from the active list; restore brings it back. Nothing is
    // deleted. Each change is one audit record, written in the same transaction.
    setArchived(projectId, archived, actor = 'owner') {
      if (typeof archived !== 'boolean') throw new StoreError('archived must be true or false.');
      const row = db.prepare('SELECT archived FROM projects WHERE id = ?').get(projectId);
      if (!row) throw new StoreError('Unknown project.');
      if ((row.archived === 1) === archived) throw new StoreError(archived ? 'The project is already archived.' : 'The project is not archived.');
      tx(() => {
        db.prepare('UPDATE projects SET archived = ? WHERE id = ?').run(archived ? 1 : 0, projectId);
        audit(actor, archived ? 'project.archive' : 'project.restore', projectId, {});
      });
      return true;
    },

    // Saving is always an explicit owner action, never automatic.
    saveItem(projectId, { kind, title, body }, actor = 'owner') {
      requireActive(projectId);
      if (!KINDS.includes(kind)) throw new StoreError('Unknown item kind.');
      const bodyJson = canonical(body ?? {});
      if (redact(bodyJson) !== bodyJson || redact(String(title)) !== String(title)) {
        throw new StoreError('The item holds personal data or a secret. Remove it before saving.');
      }
      const id = randomUUID();
      tx(() => {
        db.prepare('INSERT INTO project_items(id, project_id, kind, title, body_json, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .run(id, projectId, kind, title, bodyJson, now());
        audit(actor, 'item.save', projectId, { id, kind, title });
      });
      return id;
    },

    listItems(projectId) {
      requireProject(projectId);
      return db.prepare('SELECT id, kind, title, body_json AS body, created_at AS createdAt FROM project_items WHERE project_id = ? ORDER BY created_at')
        .all(projectId).map((r) => ({ ...r, body: JSON.parse(r.body) }));
    },

    // Records the owner's decision on one exact text and limits.
    recordApproval({ projectId = null, action, text, limits, decision }, actor = 'owner') {
      if (projectId) requireActive(projectId);
      if (!['approve', 'refuse'].includes(decision)) throw new StoreError('decision must be approve or refuse');
      const id = randomUUID();
      tx(() => {
        db.prepare('INSERT INTO approvals(id, project_id, action, text_hash, limits_json, decision, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(id, projectId, action, sha(String(text)), canonical(limits ?? {}), decision, now());
        audit(actor, `approval.${decision}`, projectId, { id, action });
      });
      return id;
    },

    // Uses an approval once. Refuses a refusal, a reused approval, or a changed text or limits.
    // Optional: projectId (must match) and maxAgeMs (the owner's decision must be recent).
    useApproval(id, { action, text, limits, projectId, maxAgeMs }) {
      return tx(() => {
        const row = db.prepare('SELECT * FROM approvals WHERE id = ?').get(id);
        if (!row) throw new StoreError('No such approval.');
        if (row.decision !== 'approve') throw new StoreError('The owner refused this.');
        if (row.used_at) throw new StoreError('This approval was already used.');
        if (row.action !== action || row.text_hash !== sha(String(text)) || row.limits_json !== canonical(limits ?? {})) {
          throw new StoreError('The text, action or limits changed since approval.');
        }
        if (projectId !== undefined && row.project_id !== projectId) throw new StoreError('This approval belongs to another project.');
        if (maxAgeMs !== undefined) {
          const age = Date.parse(now()) - Date.parse(row.decided_at);
          if (!Number.isFinite(age) || age > maxAgeMs) throw new StoreError('This approval is too old. Ask the owner again.');
        }
        db.prepare('UPDATE approvals SET used_at = ? WHERE id = ?').run(now(), id);
        audit('system', 'approval.use', row.project_id, { id, action });
        return true;
      });
    },

    // The owner's decisions for one project (or those with no project), newest first.
    // The approved text itself is never stored, only its hash.
    listApprovals(projectId = null) {
      if (projectId) requireProject(projectId);
      const rows = projectId
        ? db.prepare('SELECT id, project_id, action, text_hash, limits_json, decision, decided_at, used_at FROM approvals WHERE project_id = ? ORDER BY decided_at DESC').all(projectId)
        : db.prepare('SELECT id, project_id, action, text_hash, limits_json, decision, decided_at, used_at FROM approvals WHERE project_id IS NULL ORDER BY decided_at DESC').all();
      return rows.map((r) => ({ id: r.id, projectId: r.project_id, action: r.action, textHash: r.text_hash, limits: JSON.parse(r.limits_json), decision: r.decision, decidedAt: r.decided_at, usedAt: r.used_at }));
    },

    // The newest audit records (read-only), newest first.
    // With projectId: only the records of that project.
    listAudit({ limit = 200, projectId } = {}) {
      const n = Math.max(1, Math.min(1000, Math.trunc(Number(limit)) || 200));
      const rows = projectId
        ? db.prepare('SELECT seq, at, actor, action, project_id, detail_json, hash FROM audit WHERE project_id = ? ORDER BY seq DESC LIMIT ?').all(projectId, n)
        : db.prepare('SELECT seq, at, actor, action, project_id, detail_json, hash FROM audit ORDER BY seq DESC LIMIT ?').all(n);
      return rows
        .map((r) => ({ seq: r.seq, at: r.at, actor: r.actor, action: r.action, projectId: r.project_id, detail: JSON.parse(r.detail_json), hash: r.hash }));
    },

    audit: (actor, action, projectId, detail) => tx(() => audit(actor, action, projectId, detail)),

    // Walks the chain. Returns { ok, rows, brokenAt }.
    verifyAudit() {
      let prev = 'genesis';
      const rows = db.prepare('SELECT * FROM audit ORDER BY seq').all();
      for (const r of rows) {
        const row = { at: r.at, actor: r.actor, action: r.action, projectId: r.project_id, detail: JSON.parse(r.detail_json) };
        if (r.prev_hash !== prev || r.hash !== sha(prev + canonical(row))) return { ok: false, rows: rows.length, brokenAt: r.seq };
        prev = r.hash;
      }
      return { ok: true, rows: rows.length, brokenAt: null };
    },

    integrity: () => db.prepare('PRAGMA integrity_check').get().integrity_check === 'ok',

    // A consistent copy to a file the owner chose.
    backupTo(file) {
      db.prepare('VACUUM INTO ?').run(file);
      return file;
    },

    // The AI Connector's spending book: one meta row per UTC day ('spend:YYYY-MM-DD'), so the caps
    // hold after a restart. Rehearsal numbers while only the mock exists.
    spentOn: (day) => {
      checkDay(day);
      const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(`spend:${day}`);
      return row ? Number(row.value) : 0;
    },
    setSpent: (day, usd) => {
      checkDay(day);
      if (!Number.isFinite(usd) || usd < 0) throw new StoreError('A spent amount must be a number of 0 or more.');
      db.prepare('INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(`spend:${day}`, String(usd));
    },
    spending: () => db.prepare("SELECT key, value FROM meta WHERE key LIKE 'spend:%' ORDER BY key").all()
      .map((r) => ({ day: r.key.slice(6), usd: Number(r.value) })),

    close: () => db.close(),
    _db: db, // tests only
  };
}

// Opens a store and refuses to start if it is damaged or its audit chain is broken.
export function openChecked(file, options) {
  const store = openStore(file, options);
  try {
    // Schema guard: a file written by a newer version (or with no valid version) is not opened.
    const version = store.schemaVersion();
    if (!Number.isInteger(version) || version < 1) throw new StoreError('The database has no valid schema version.');
    if (version > SCHEMA_VERSION) throw new StoreError(`The database was written by a newer version (schema ${version}); this version reads schema ${SCHEMA_VERSION} only.`);
    if (!store.integrity()) throw new StoreError('The database failed its integrity check.');
    const chain = store.verifyAudit();
    if (!chain.ok) throw new StoreError(`The audit chain is broken at record ${chain.brokenAt}.`);
  } catch (error) {
    // Close before refusing, also when a check itself throws (e.g. unreadable detail), so the file is not left open.
    store.close();
    throw error;
  }
  return store;
}
