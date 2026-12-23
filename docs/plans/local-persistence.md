# Local persistence behind the bridge (design, 2026-12-12)

**Status: built** in `src/store/store.mjs` and used by the bridge. This is the original
design. When it was written, the app kept everything in browser storage, which
any user of the browser can clear and which is not shared with the engine.

## 1. Choice: Node's built-in SQLite (`node:sqlite`)

Checked on 2026-12-12, without installing anything: Node
v26.15.0 opens `node:sqlite` (`DatabaseSync`), creates a `STRICT` table, writes and
reads; SQLite version 3.54.1. No package is needed, which keeps the engine
dependency-free.

| Option | Verdict |
| --- | --- |
| `node:sqlite` | **Recommended.** Built in, transactions, constraints, triggers, one file |
| JSON files | No transactions or integrity checks; easy to corrupt |
| Third-party driver | Adds a dependency; not needed |

Caveat: check the Node docs for the module's stability label before relying on it,
and pin the minimum Node version in the app README.

## 2. Where it lives

- One file outside both repositories, for example
  `AI-Collector-data\collector.db` next to the repository folder, so it can never be committed.
- Only the bridge process opens it. The browser talks to the bridge; it never
  sees the file or SQL.
- Research results are **not** stored automatically (foundation rule). Storing a
  report is an explicit owner action, per project.

## 3. Tables

| Table | Key columns | Notes |
| --- | --- | --- |
| `projects` | id, name, created_at, archived | Name only; no business details |
| `project_items` | id, project_id, kind (report, note, template), title, body_json, created_at | Saved by the owner only |
| `approvals` | id, project_id, action, exact_text_hash, limits_json, decided_by, decision, decided_at | One row per decision; never reused |
| `audit` | seq, at, actor, action, project_id, detail_json, prev_hash, hash | Append-only, hash chain |
| `meta` | key, value | schema version, created date |

All tables `STRICT`, foreign keys on, `project_id` on every project row.

## 4. Append-only audit

- Triggers refuse `UPDATE` and `DELETE` on `audit`.
- Each row stores `hash = sha256(prev_hash + canonical row)`. A check walks the
  chain and reports the first broken row.
- This detects tampering by the app; it cannot stop the computer's owner from
  replacing the file. That limit is stated in the UI.
- No research content, keys or personal data in `detail_json`; it passes `redact()`.

## 5. Access boundaries

- Every query takes a `project_id`; the bridge never runs a cross-project query
  except the project list.
- The bridge keeps today's rules: local address only, fixed routes, body limits,
  client header (not a login).
- A real sign-in arrives only with a backend; until then the owner of this computer
  is the only user, and the UI says so.

## 6. Integrity, recovery, backup

- WAL mode; every write in a transaction; `PRAGMA integrity_check` and the audit
  chain check at bridge start, with a clear refusal if either fails.
- Backup: `VACUUM INTO` a dated copy in a backup folder chosen by the owner, on
  request and before each schema change. Keep the last N copies.
- Restore: stop the bridge, copy a backup over the file, run both checks.
- Schema changes: numbered migrations in `meta.schema_version`, each tested on a copy.

## 7. Tests to write with it

Project separation; audit update/delete refused; broken chain detected; integrity
failure refuses start; backup and restore round trip; no research content stored
without an explicit save.

## 8. Prototype (2026-12-12, isolated copy only)

`src/store/store.mjs` implements sections 3-6 with `node:sqlite`; `tests/store.test.mjs`
has 8 passing tests: project separation, personal data refused, unrounded cost
saved, single-use exact approvals, audit update/delete refused, tampering detected,
failed writes leave nothing, backup/restore round trip with a broken chain refusing
to open. It is not wired to the bridge. Moving it behind the bridge is app-session
work after the owner approves.
