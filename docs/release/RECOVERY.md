# Recovering the local store

The store is one file, `collector.db`, in the folder **`AI-Collector-data`**, next to the repository folder (not inside it). Backups are in `AI-Collector-data\backups`. The app never deletes a backup.

## 1. How you notice a problem
The Store screen (or `GET /store/status`) says **closed**, with a reason. For example:
- "failed its integrity check": the file is damaged.
- "The audit chain is broken at record N": a saved record was changed outside the app.
- "written by a newer version (schema N)": a newer AI-Collector wrote this file.
- "empty (0 bytes) although backups exist": the file was emptied, and data may be lost.
- "could not be opened": the file is not a database.

While the store is closed, the rest of the app works. Projects, saving and the AI Connector wait: the connector sends nothing, because its spending book is kept in the store.

## 2. Easiest way: restore in the app (works even while the store is closed)
1. Open **Store → Backups**. The list shows the backups even while the store is closed.
2. Pick the newest backup from before the problem, and press **Restore**.
3. The bridge first checks that backup, without changing it: is it a database, does it pass the integrity check, is its audit chain intact? A damaged backup is refused, and nothing changes.
4. Your current file is kept as a **safety copy** in `backups` (`…-before-restore.db`), so nothing is thrown away. When the store was closed, that file is copied byte for byte, never opened.
5. The store reopens, and an audit record `store.restore` is written (with `whileClosed: true` if the store was closed).

**Good to know:**
- A restore goes back to the backup's moment, including its audit records and single-use approvals. Anything newer stays only in the safety copy.
- The AI Connector's spending for each day is never lowered by a restore.

## 3. By hand (only if the app cannot help, for example when the bridge will not start)
1. **Stop the bridge:** close its terminal window, or press Ctrl+C there. Leave your app on port 8080 alone; it does not hold the file.
2. In `AI-Collector-data`, rename `collector.db` to `collector-damaged.db`. If `collector.db-wal` and `collector.db-shm` are there, rename them the same way (`collector-damaged.db-wal`, `collector-damaged.db-shm`). Do not delete anything.
3. Copy the chosen backup from `AI-Collector-data\backups` into `AI-Collector-data`, and rename the copy to `collector.db`.
4. Start the bridge again (`npm run bridge` in the repository folder). The store screen should say **available**, with the integrity check and audit chain both OK.
5. If it still says closed, try the next older backup, repeating steps 1 to 4.
6. **No backup at all:** move the damaged files away as in step 2, then start the bridge. It creates a new, empty store. Keep the damaged files; they may still be readable with an SQLite tool.

## 4. When the file format changes
Since 2026-12-23 the store uses format 2. The first time this version opens an older file, it makes a verified backup, upgrades the file and writes `store.migrated` to the audit log. If the upgrade fails, the file is left as it was. An older version of the app cannot open an upgraded file: to go back, restore the backup made just before the upgrade.

## 5. Things this does not cover
- The audit chain shows changes made through the app. It cannot stop someone with access to this computer from replacing the whole file together with all its backups. To protect against that, keep a copy of `AI-Collector-data` somewhere else (for example an external drive), and do it yourself.
- Backups are made only when you press Backup. There is no schedule yet.
