// REAL check 3: approval security on a real bridge child process over real HTTP.
// The 10-minute expiry cannot be set on a running bridge (createBridge passes no clock to the connector
// routes), so expiry is proven with scripts/real-expiry-check.mjs: the SAME connector-routes.mjs code with
// an injected fake clock and a real SQLite spending book, in its own process.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, openSync, closeSync, ftruncateSync } from 'node:fs';
import { join } from 'node:path';
import { APP } from './bridge-helpers';
import { cleanup, freshDataDir, get, post, spent, startChild, type Child } from './helpers/real-bridge';

const LONG = 120000;

describe('REAL approval security', () => {
  let c: Child;
  const preview = async (prompt: string) => (await post(c.port, '/connector/preview', { prompt })).json().result;
  const run = (prompt: string, approvedHash: unknown) => post(c.port, '/connector/run', { prompt, approvedHash });

  beforeAll(async () => { c = await startChild(freshDataDir()); }, LONG);
  afterAll(cleanup);

  it('a replayed approval is refused (single use) and books nothing', async () => {
    const p = await preview('Replay test caption.');
    const first = await run('Replay test caption.', p.hash);
    expect(first.status).toBe(200);
    const booked = await spent(c.port);
    for (let i = 0; i < 3; i += 1) {
      const again = await run('Replay test caption.', p.hash);
      expect(again.status).toBe(403);
      expect(again.json().error.code).toBe('not-approved');
    }
    expect(await spent(c.port)).toBe(booked);
  }, LONG);

  it('a hash for different text is refused and consumes nothing: the right text still runs afterwards', async () => {
    const a = await preview('The text the owner saw.');
    const before = await spent(c.port);
    const wrong = await run('A different text that was swapped in.', a.hash);
    expect(wrong.status).toBe(403);
    expect(wrong.json().error.message).toMatch(/different text/);
    expect(await spent(c.port)).toBe(before);
    // also a hash that was never previewed, and malformed ones
    const unknown = await run('The text the owner saw.', 'f'.repeat(64));
    expect(unknown.status).toBe(403);
    for (const bad of [undefined, null, 5, '', 'abc', 'G'.repeat(64), 'A'.repeat(64), a.hash.slice(0, 63), `${a.hash}0`]) expect((await run('The text the owner saw.', bad)).status, String(bad)).toBe(403);
    expect(await spent(c.port)).toBe(before);
    const right = await run('The text the owner saw.', a.hash); // the approval was NOT used up by the refusals
    expect(right.status).toBe(200);
  }, LONG);

  it('a hash previewed for text A cannot be moved onto text B even by one letter or one space', async () => {
    const a = await preview('Write a caption about the garden flat.');
    for (const changed of ['Write a caption about the garden flat. ', 'Write a caption about the garden flat', 'write a caption about the garden flat.', 'Write a caption about the garden flat!']) {
      expect((await run(changed, a.hash)).status, changed).toBe(403);
    }
  }, LONG);

  it('an unknown field in a body is refused (no hidden way to pass a provider, key or cap)', async () => {
    const p = await preview('Unknown field test.');
    for (const extra of [{ provider: 'live' }, { apiKey: 'test-key-not-real-0001' }, { caps: { perDayUsd: 5 } }, { model: 'opus' }]) {
      const r = await post(c.port, '/connector/run', { prompt: 'Unknown field test.', approvedHash: p.hash, ...extra });
      expect(r.status).toBe(400);
      expect(r.body).not.toMatch(/test-key-not-real-0001/);
    }
    expect((await run('Unknown field test.', p.hash)).status).toBe(200); // refusals did not use the approval up
  }, LONG);

  it('only 20 approvals stay open: the oldest is dropped when a 21st is previewed', async () => {
    const texts = Array.from({ length: 21 }, (_, i) => `Open approval number ${i + 1}.`);
    const hashes: string[] = [];
    for (const t of texts) hashes.push((await preview(t)).hash);
    const before = await spent(c.port);
    const oldest = await run(texts[0], hashes[0]);
    expect(oldest.status).toBe(403); // pushed out
    expect(await spent(c.port)).toBe(before);
    for (const i of [1, 10, 20]) expect((await run(texts[i], hashes[i])).status, `approval ${i + 1}`).toBe(200);
    // re-previewing the same text does not add a second open approval
    const same = await preview('Same text twice.');
    const same2 = await preview('Same text twice.');
    expect(same2.hash).toBe(same.hash);
  }, LONG);

  it('the 10-minute expiry (fake clock, same routes code, real SQLite book)', () => {
    const dir = freshDataDir();
    const out = JSON.parse(execFileSync(process.execPath, [join(APP, 'scripts', 'real-expiry-check.mjs'), '--data', dir], { encoding: 'utf8' }));
    expect(out.ttlMs).toBe(600000);
    expect(out.justBefore).toMatchObject({ status: 200 });
    expect(out.exactlyAtLimit).toMatchObject({ status: 200 }); // allowed up to and including 10:00.000
    expect(out.justAfter).toMatchObject({ status: 403, code: 'not-approved' });
    expect(out.anHour).toMatchObject({ status: 403, code: 'not-approved' });
    expect(out.replayOfExpired).toMatchObject({ status: 403 });
    expect(out.afterNewPreview).toMatchObject({ status: 200 }); // a fresh preview works again
    expect(out.freshAfterStale).toMatchObject({ status: 200 });
  }, LONG);

  it('a closed store gives 503 store-unavailable on run and writes; preview still works; nothing runs', async () => {
    const dir = freshDataDir();
    const good = await startChild(dir);
    expect((await post(good.port, '/store/backup', {})).status).toBe(200);
    // make a damaged database file next to the good backups folder
    const bad = freshDataDir();
    mkdirSync(join(bad, 'backups'));
    const { readdirSync } = await import('node:fs');
    const backup = readdirSync(join(dir, 'backups'))[0];
    copyFileSync(join(dir, 'backups', backup), join(bad, 'collector.db'));
    const fd = openSync(join(bad, 'collector.db'), 'r+'); ftruncateSync(fd, 200); closeSync(fd);
    const closed = await startChild(bad);
    expect((await get(closed.port, '/store/status')).json().available).toBe(false);
    const p = (await post(closed.port, '/connector/preview', { prompt: 'Closed store test.' })).json().result;
    expect(p.hash).toMatch(/^[0-9a-f]{64}$/);
    const r = await post(closed.port, '/connector/run', { prompt: 'Closed store test.', approvedHash: p.hash });
    expect(r.status).toBe(503);
    expect(r.json().error.code).toBe('store-unavailable');
    expect(r.body).not.toMatch(/SIMULATED/);
    for (const [path, body] of [['/projects/create', { name: 'x' }], ['/approvals/record', { action: 'recommendation.stop', text: 'Stop it.', decision: 'approve' }], ['/store/backup', {}]] as const) {
      const w = await post(closed.port, path, body);
      expect(w.status, path).toBe(503);
      expect(w.json().error.code).toBe('store-unavailable');
    }
  }, LONG);

  it('approvals recorded in the store are decisions only: nothing is sent, spent or published, and the text is stored as a hash', async () => {
    const created = (await post(c.port, '/projects/create', { name: 'Approval record project' })).json().project;
    const rec = await post(c.port, '/approvals/record', { projectId: created.id, action: 'recommendation.stop', text: 'Stop the ad set called Garden Flat.', limits: { maxSpendUsd: 0 }, decision: 'approve' });
    expect(rec.status).toBe(200);
    expect(rec.json().note).toMatch(/Nothing was published/);
    const list = (await post(c.port, '/approvals/list', { projectId: created.id })).json().approvals;
    expect(list).toHaveLength(1);
    expect(list[0].textHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(list)).not.toMatch(/Garden Flat/);
  }, LONG);
});
