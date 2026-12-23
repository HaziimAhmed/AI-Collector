// A test-only script: proves the 10-minute approval expiry of bridge/connector-routes.mjs with a fake clock.
// The running bridge has no way to set its clock (createBridge does not pass `now`), so the same
// connector routes are run here with a fake clock and a REAL SQLite spending book in --data <folder>.
// Prints one JSON line. Never listens on a port.
import { resolve } from 'node:path';
await import('../bridge/no-outbound.mjs');
const { loadConnector, loadStore } = await import('../bridge/engine-access.mjs');
const { createConnectorRoutes, APPROVAL_TTL_MS } = await import('../bridge/connector-routes.mjs');

const dataDir = process.argv[process.argv.indexOf('--data') + 1];
if (!dataDir || /AI-Collector-data[\\/]?$/.test(resolve(dataDir))) { console.error('REFUSED: a temporary --data folder is required.'); process.exit(3); }
const { mkdirSync } = await import('node:fs');
mkdirSync(dataDir, { recursive: true });
const store = (await loadStore()).openChecked(`${dataDir}/expiry.db`);
const ledger = { load: (d) => store.spentOn(d), save: (d, u) => store.setSpent(d, u) };

let t = Date.parse('2026-12-14T10:00:00.000Z');
const routes = createConnectorRoutes(await loadConnector(), { ledger, now: () => t });
const preview = (prompt) => routes.POST['/connector/preview']({ prompt }).result;
const run = async (prompt, approvedHash) => {
  try { const r = await routes.POST['/connector/run']({ prompt, approvedHash }); return { status: 200, simulated: r.result.simulated }; } catch (e) { return { status: e.status ?? 500, code: e.code ?? null }; }
};
const out = { ttlMs: APPROVAL_TTL_MS };

let h = preview('Expiry check A').hash; t += APPROVAL_TTL_MS - 1;       // 9:59.999 later
out.justBefore = await run('Expiry check A', h);
h = preview('Expiry check B').hash; t += APPROVAL_TTL_MS;               // exactly 10:00.000 later
out.exactlyAtLimit = await run('Expiry check B', h);
h = preview('Expiry check C').hash; t += APPROVAL_TTL_MS + 1;           // 10:00.001 later
out.justAfter = await run('Expiry check C', h);
const spentAfterExpired = store.spentOn(new Date(t).toISOString().slice(0, 10));
h = preview('Expiry check D').hash; t += 60 * 60 * 1000;                // an hour later
out.anHour = await run('Expiry check D', h);
out.replayOfExpired = await run('Expiry check D', h);
// a fresh preview after expiry works again
h = preview('Expiry check D').hash;
out.afterNewPreview = await run('Expiry check D', h);
// an old, expired approval is dropped when a new one is issued (the open list does not grow with dead entries)
for (let i = 0; i < 5; i += 1) preview(`stale ${i}`);
t += APPROVAL_TTL_MS + 1000;
h = preview('Fresh after stale').hash;
out.freshAfterStale = await run('Fresh after stale', h);
out.spentBookedForExpired = spentAfterExpired;
store.close();
console.log(JSON.stringify(out));
