// The owner's local project store behind the bridge (engine src/store/store.mjs,
// node:sqlite). The database file lives OUTSIDE both repositories, in a folder
// next to the repository folder, never inside it: AI-Collector-data/collector.db. Only this process opens it;
// the browser never sees the file, a path or SQL.
//
// Rules: nothing is saved unless the owner presses Save; every read and write
// names one project; the audit log is append-only and hash-chained; the store
// refuses personal data and secrets (engine redact()). If the file is damaged
// or its audit chain is broken, the store stays closed and says why; the rest
// of the bridge keeps working, and a verified backup can still be restored.
// It also keeps the AI Connector's spending book (ledger), so caps hold after a restart.

import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RouteError } from './analyze.mjs';

export const DEFAULT_DATA_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../AI-Collector-data');
const DB_NAME = 'collector.db';
const ID = /^[0-9a-f-]{36}$/;
const ACTION = /^[a-z][a-z0-9.-]{1,79}$/;
/** Only files this bridge wrote: a backup, or the safety copy made before a restore. */
const BACKUP_FILE = /^collector-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z(-before-restore)?\.db$/;
const MAX_LISTED_BACKUPS = 100;
const SQLITE_HEADER = Buffer.from('SQLite format 3\0', 'latin1');
/** App views made only of engine functions; everything else must be an engine format. */
const APP_VIEWS = { 'ai-collector-app-performance-view': 1 };

const only = (body, keys) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new RouteError(400, 'invalid-input', 'The body must be a JSON object.');
  const extra = Object.keys(body).filter((k) => !keys.includes(k));
  if (extra.length) throw new RouteError(400, 'invalid-input', 'Unknown fields.', extra.map((k) => `unknown field: ${k}`));
};
const projectId = (v, optional = false) => {
  if (optional && (v === undefined || v === null)) return null;
  if (typeof v !== 'string' || !ID.test(v)) throw new RouteError(400, 'invalid-input', 'projectId must be a project id.');
  return v;
};
const text = (v, name, max) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new RouteError(400, 'invalid-input', `${name} must be text of 1 to ${max} letters.`);
  return v.trim();
};

/** Opens the store (or records why it is closed) and returns the store routes. */
/** Reads the saved spending rows from a closed database copy (read-only). If the copy cannot be read, nothing is carried. */
function readSpendingBestEffort(file) {
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    return db.prepare("SELECT key, value FROM meta WHERE key LIKE 'spend:%'").all()
      .map((r) => ({ day: String(r.key).slice(6), usd: Number(r.value) })).filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.day) && Number.isFinite(r.usd) && r.usd > 0);
  } catch { return []; } finally { try { db?.close(); } catch { /* ignore */ } }
}

export function createStoreRoutes(storeModule, facts, { dataDir = DEFAULT_DATA_DIR, now = () => new Date() } = {}) {
  let store = null;
  let closedReason = null;
  let warning = null;
  const dbFile = join(dataDir, DB_NAME);
  const backupDir = join(dataDir, 'backups');
  const stamp = () => now().toISOString().replace(/[:.]/g, '-');
  const removeDb = (file) => { for (const f of [file, `${file}-wal`, `${file}-shm`]) rmSync(f, { force: true }); };
  // Best effort for a temporary check copy: Windows may still hold a file that failed to open.
  const tidy = (file) => { try { removeDb(file); } catch { /* left for the next start; never served */ } };
  try {
    if (!existsSync(dataDir)) mkdirSync(dataDir, { recursive: true });
    // A 0-byte database file would silently open as a new, empty store. With backups present
    // that is likely lost data, so the store stays closed; without backups it opens with a warning.
    if (existsSync(dbFile) && statSync(dbFile).isFile() && statSync(dbFile).size === 0) {
      if (existsSync(backupDir) && readdirSync(backupDir).some((f) => BACKUP_FILE.test(f))) {
        throw new storeModule.StoreError('The database file is empty (0 bytes) although backups exist, so its data may have been lost. Restore a backup (see RECOVERY.md).');
      }
      warning = 'The database file was empty (0 bytes) when the bridge started, so a new, empty store was set up.';
    }
    store = storeModule.openChecked(dbFile);
  } catch (error) {
    closedReason = error instanceof storeModule.StoreError ? error.message : 'The local store could not be opened.';
  }
  const need = () => {
    if (!store) throw new RouteError(503, 'store-unavailable', `The local store is closed: ${closedReason}`);
    return store;
  };
  // Store refusals (unknown project, personal data, reused approval) are 400 with the store's reason.
  const call = (fn) => {
    try { return fn(); } catch (error) {
      if (error instanceof storeModule.StoreError) throw new RouteError(400, 'invalid-input', error.message);
      throw error;
    }
  };
  const knownFormat = (result) => {
    if (!result || typeof result !== 'object' || Array.isArray(result)) return false;
    const want = facts.contracts[result.type] ?? APP_VIEWS[result.type];
    return want !== undefined && result.version === want && result.live !== true;
  };
  const summary = (item) => ({ id: item.id, kind: item.kind, title: item.title, type: item.body?.type ?? null, createdAt: item.createdAt, result: item.body });
  const shape = (p) => ({ id: p.id, name: p.name, createdAt: p.createdAt, archived: p.archived === 1 });
  const setArchived = (body, archived) => {
    only(body, ['projectId']);
    const id = projectId(body.projectId);
    call(() => need().setArchived(id, archived));
    return { project: shape(need().listProjects().find((p) => p.id === id)) };
  };
  const listBackups = () => {
    if (!existsSync(backupDir)) return [];
    return readdirSync(backupDir).filter((f) => BACKUP_FILE.test(f))
      .map((file) => { const s = statSync(join(backupDir, file)); return { file, bytes: s.size, createdAt: s.mtime.toISOString(), safetyCopy: file.endsWith('-before-restore.db') }; })
      .sort((a, b) => b.file.localeCompare(a.file)).slice(0, MAX_LISTED_BACKUPS);
  };

  // Restore = only existing store calls: check the backup (openChecked: integrity and audit
  // chain), make a safety backup of the current store (backupTo), swap the file, reopen it
  // checked, then write one audit record. If anything fails, the current store comes back.
  // It also works while the store is CLOSED (damaged file, broken chain, newer schema): the
  // closed file is copied unopened into the backups folder as the safety copy, then replaced.
  function restore(body) {
    only(body, ['file']);
    if (typeof body.file !== 'string' || !BACKUP_FILE.test(body.file)) throw new RouteError(400, 'invalid-input', 'file must be the name of a backup from the list.');
    const source = join(backupDir, body.file);
    if (!existsSync(source)) throw new RouteError(400, 'invalid-input', 'No backup with that name.');
    const current = store; // null while the store is closed
    const refuse = (why) => new RouteError(400, 'invalid-input', `This backup cannot be restored: ${why}`);
    // A file that does not start like an SQLite database is refused before it is ever opened.
    if (!readFileSync(source).subarray(0, 16).equals(SQLITE_HEADER)) throw refuse('it is not a database file.');
    const candidate = `${dbFile}.restore-check-${stamp()}`;
    copyFileSync(source, candidate); // the backup file itself is never opened or changed
    try {
      storeModule.openChecked(candidate).close();
    } catch (error) {
      tidy(candidate);
      throw refuse(error instanceof storeModule.StoreError ? error.message : 'it could not be opened.');
    }
    let safetyCopy = `collector-${stamp()}-before-restore.db`;
    const safetyFile = join(backupDir, safetyCopy);
    if (!existsSync(backupDir)) mkdirSync(backupDir, { recursive: true });
    let carried = current ? current.spending() : []; // the spending book must not go back in time
    if (current) {
      current.backupTo(safetyFile);
      current.close();
    } else if (existsSync(dbFile) && statSync(dbFile).isFile()) {
      // never opened: copied byte for byte, with its write-ahead files, for manual recovery
      for (const s of ['', '-wal', '-shm']) if (existsSync(dbFile + s)) copyFileSync(dbFile + s, safetyFile + s);
      carried = readSpendingBestEffort(safetyFile); // R-A-1: a restore while closed must not lower today's spend
    } else {
      safetyCopy = null;
    }
    store = null;
    try {
      removeDb(dbFile);
      renameSync(candidate, dbFile);
      store = storeModule.openChecked(dbFile);
    } catch {
      store = null;
      try { removeDb(dbFile); } catch { /* reported below */ }
      if (safetyCopy) for (const s of ['', '-wal', '-shm']) if (existsSync(safetyFile + s)) copyFileSync(safetyFile + s, dbFile + s);
      tidy(candidate);
      if (!current) throw new RouteError(503, 'store-unavailable', 'The restore failed; the closed file was put back and the store stays closed.');
      store = storeModule.openChecked(dbFile);
      throw new RouteError(503, 'store-unavailable', 'The restore failed, so the store was put back as it was.');
    }
    closedReason = null;
    warning = null;
    for (const { day, usd } of carried) if (usd > store.spentOn(day)) store.setSpent(day, usd);
    store.audit('owner', 'store.restore', null, { file: body.file, safetyCopy, ...(current ? {} : { whileClosed: true }) });
    return { restored: { file: body.file, safetyCopy, folder: 'AI-Collector-data/backups', projects: store.listProjects().length, ...(current ? {} : { whileClosed: true }) } };
  }

  return {
    status: () => {
      if (!store) return { available: false, reason: closedReason, file: DB_NAME };
      const chain = store.verifyAudit();
      return { available: true, file: DB_NAME, schemaVersion: store.schemaVersion(), integrity: store.integrity(), audit: chain, projects: store.listProjects().length,
        note: 'The audit chain detects changes made by the app; it cannot stop the owner of this computer from replacing the file.', ...(warning ? { warning } : {}) };
    },
    GET: {
      '/projects': () => ({ projects: need().listProjects().map(shape) }),
      '/audit': () => { const s = need(); return { chain: s.verifyAudit(), records: s.listAudit({ limit: 200 }) }; },
      '/store/backups': () => ({ backups: listBackups(), folder: 'AI-Collector-data/backups' }), // also while closed, so a backup can be chosen
    },
    POST: {
      '/projects/create': (body) => {
        only(body, ['name']);
        const name = text(body.name, 'name', 120);
        const id = call(() => need().createProject(name));
        return { project: need().listProjects().find((p) => p.id === id) };
      },
      '/projects/items': (body) => {
        only(body, ['projectId']);
        return { items: call(() => need().listItems(projectId(body.projectId))).map(summary).reverse() };
      },
      '/projects/items/save': (body) => {
        only(body, ['projectId', 'title', 'result']);
        const id = projectId(body.projectId);
        const title = text(body.title, 'title', 200);
        if (!knownFormat(body.result)) throw new RouteError(400, 'invalid-input', 'Only an engine result in a known format and version can be saved.');
        const itemId = call(() => need().saveItem(id, { kind: 'report', title, body: body.result }));
        return { item: { id: itemId, title, type: body.result.type } };
      },
      '/approvals/record': (body) => {
        only(body, ['projectId', 'action', 'text', 'limits', 'decision']);
        const pid = projectId(body.projectId, true);
        if (typeof body.action !== 'string' || !ACTION.test(body.action)) throw new RouteError(400, 'invalid-input', 'action must be a short code such as recommendation.stop.');
        const exact = text(body.text, 'text', 2000);
        if (body.limits !== undefined && (typeof body.limits !== 'object' || body.limits === null || Array.isArray(body.limits))) throw new RouteError(400, 'invalid-input', 'limits must be an object.');
        if (!['approve', 'refuse'].includes(body.decision)) throw new RouteError(400, 'invalid-input', 'decision must be approve or refuse.');
        const id = call(() => need().recordApproval({ projectId: pid, action: body.action, text: exact, limits: body.limits ?? {}, decision: body.decision }));
        return { approval: { id, decision: body.decision }, note: 'Recorded only. Nothing was published, changed, paused or spent; the app cannot do that.' };
      },
      '/approvals/list': (body) => {
        only(body, ['projectId']);
        return { approvals: call(() => need().listApprovals(projectId(body.projectId, true))) };
      },
      '/store/backup': (body) => {
        only(body, []);
        if (!existsSync(backupDir)) mkdirSync(backupDir, { recursive: true });
        const name = `collector-${stamp()}.db`;
        need().backupTo(join(backupDir, name));
        call(() => need().audit('owner', 'store.backup', null, { file: name }));
        return { backup: { file: name, folder: 'AI-Collector-data/backups' } };
      },
      '/projects/archive': (body) => setArchived(body, true),
      '/projects/restore': (body) => setArchived(body, false),
      '/store/restore': (body) => restore(body),
    },
    // The connector's spending book lives in the store. While the store is closed it cannot be
    // read or saved, so the connector refuses every call (nothing is sent).
    ledger: {
      load: (day) => { if (!store) throw new Error('The local store is closed.'); return store.spentOn(day); },
      save: (day, usd) => { if (!store) throw new Error('The local store is closed.'); store.setSpent(day, usd); },
      // One hash-chained audit record per connector run. Never the text itself: only its hash.
      audit: (action, detail) => { if (!store) throw new Error('The local store is closed.'); store.audit('bridge', action, null, detail); },
    },
    // For the platform routes (platform-routes.mjs): the open store handle, or null while the store is closed.
    // Always read through this function: a restore swaps the handle.
    current: () => store,
    closedReason: () => closedReason,
    close: () => store?.close(),
  };
}
