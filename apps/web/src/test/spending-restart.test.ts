// Spending totals across REAL process restarts: the bridge runs as its own Node process,
// is killed, and a new process on the same data folder must report exactly the same totals
// and the same remaining cap. Also: restore never lowers the total, a new day starts at 0
// while the old day stays on record, and the day cap holds after a restart. Mock only.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { call, startHarness } from './bridge-helpers';
import { enginePresent, needEngine } from './engine-presence';

vi.setConfig({ testTimeout: 120000 });
const dirs: string[] = [];
const kids: Array<{ kill: () => void }> = [];
afterAll(() => { for (const k of kids) k.kill(); for (const d of dirs) { try { rmSync(d, { recursive: true, force: true }); } catch { /* temp */ } } });
const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'aic-spend-')); dirs.push(d); return d; };
async function boot(dataDir: string) {
  const h = await startHarness({}, dataDir);
  kids.push(h.child);
  const post = (path: string, value: unknown) => call(h.port, { method: 'POST', path, body: JSON.stringify(value), headers: { 'Content-Type': 'application/json' } });
  const get = (path: string) => call(h.port, { path });
  const status = async () => (await get('/connector/status')).json().result as { spentTodayUsd: number; caps: { perCallUsd: number; perDayUsd: number } };
  const spend = async (prompt: string) => {
    const hash = (await post('/connector/preview', { prompt })).json().result.hash;
    return post('/connector/run', { prompt, approvedHash: hash });
  };
  return { ...h, post, get, status, spend, stop: () => new Promise<void>((ok) => { h.child.once('exit', () => ok()); h.child.kill(); }) };
}
const today = () => new Date().toISOString().slice(0, 10);
async function withDb<T>(dir: string, fn: (db: import('node:sqlite').DatabaseSync) => T): Promise<T> {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(dir, 'collector.db'));
  try { return fn(db); } finally { db.close(); }
}

describe.skipIf(!enginePresent)('spending totals across real restarts', () => {
  it('spend, kill the process, start a new one: the total and the remaining cap are exactly the same, and spending continues from there', async (ctx) => {
    needEngine(ctx);
    const dir = tmp();
    let b = await boot(dir);
    for (const p of ['Write one caption.', 'Write a second caption for an invented course.', 'Third.']) expect((await b.spend(p)).status).toBe(200);
    const s1 = await b.status();
    expect(s1.spentTodayUsd).toBeGreaterThan(0);
    await b.stop();
    b = await boot(dir); // a completely new process
    const s2 = await b.status();
    expect(s2.spentTodayUsd).toBe(s1.spentTodayUsd);
    expect(s2.caps.perDayUsd - s2.spentTodayUsd).toBe(s1.caps.perDayUsd - s1.spentTodayUsd);
    const run = (await b.spend('Fourth.')).json().result;
    const s3 = await b.status();
    expect(s3.spentTodayUsd).toBeCloseTo(s1.spentTodayUsd + run.costUsd, 12);
    expect(run.realCostUsd).toBe(0); // the stand-in spends no real money
    await b.stop();
    b = await boot(dir);
    expect((await b.status()).spentTodayUsd).toBe(s3.spentTodayUsd);
  });

  it('restore: restoring an older backup (taken before the spending) does not lower the total, also after a restart', async (ctx) => {
    needEngine(ctx);
    const dir = tmp();
    let b = await boot(dir);
    const file = (await b.post('/store/backup', {})).json().backup.file; // taken at 0 spent
    expect((await b.spend('Write one caption.')).status).toBe(200);
    const spent = (await b.status()).spentTodayUsd;
    expect(spent).toBeGreaterThan(0);
    expect((await b.post('/store/restore', { file })).status).toBe(200);
    expect((await b.status()).spentTodayUsd).toBe(spent);
    await b.stop();
    b = await boot(dir);
    expect((await b.status()).spentTodayUsd).toBe(spent);
  });

  it('day rollover: only today counts; an earlier day stays on record untouched', async (ctx) => {
    needEngine(ctx);
    const dir = tmp();
    let b = await boot(dir);
    expect((await b.spend('Write one caption.')).status).toBe(200);
    const spent = (await b.status()).spentTodayUsd;
    await b.stop();
    await withDb(dir, (db) => { db.prepare('INSERT INTO meta(key, value) VALUES (?, ?)').run('spend:2020-01-01', '1.99'); });
    b = await boot(dir);
    expect((await b.status()).spentTodayUsd).toBe(spent); // the old day is not counted today
    await b.stop();
    const rows = await withDb(dir, (db) => db.prepare("SELECT key, value FROM meta WHERE key LIKE 'spend:%' ORDER BY key").all() as { key: string; value: string }[]);
    expect(rows).toEqual([{ key: 'spend:2020-01-01', value: '1.99' }, { key: `spend:${today()}`, value: String(spent) }]);
  });

  it('cap ceiling: near the day cap a call is refused (429) and books nothing, and the cap still holds after a restart', async (ctx) => {
    needEngine(ctx);
    const dir = tmp();
    let b = await boot(dir);
    const cap = (await b.status()).caps.perDayUsd;
    await b.stop();
    await withDb(dir, (db) => { db.prepare('INSERT INTO meta(key, value) VALUES (?, ?)').run(`spend:${today()}`, String(cap - 0.0000001)); });
    b = await boot(dir);
    const before = (await b.status()).spentTodayUsd;
    expect(before).toBe(cap - 0.0000001);
    const refused = await b.spend('Write one caption.');
    expect(refused.status).toBe(429);
    expect(refused.json().error.code).toBe('cap-reached');
    expect((await b.status()).spentTodayUsd).toBe(before);
    await b.stop();
    b = await boot(dir);
    expect((await b.spend('Write one caption.')).status).toBe(429);
    expect((await b.status()).spentTodayUsd).toBe(before);
  });
});

describe.skipIf(!enginePresent)('connector runs in the real audit chain', () => {
  it('each run writes one connector.run record without the text, the chain stays valid, and it survives a restart', async (ctx) => {
    needEngine(ctx);
    const dir = tmp();
    let b = await boot(dir);
    expect((await b.spend('Invented caption text for a test.')).status).toBe(200);
    const audit = (await b.get('/audit')).json();
    const runs = audit.records.filter((r: { action: string }) => r.action === 'connector.run');
    expect(runs).toHaveLength(1);
    expect(audit.chain.ok).toBe(true);
    expect(JSON.stringify(runs)).not.toContain('Invented caption text');
    await b.stop();
    b = await boot(dir);
    const again = (await b.get('/audit')).json();
    expect(again.records.filter((r: { action: string }) => r.action === 'connector.run')).toHaveLength(1);
    expect(again.chain.ok).toBe(true);
    await b.stop();
  });
});
