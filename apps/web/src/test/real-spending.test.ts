// REAL check 1: the spending book across real restarts.
// Real child processes (bridge/app.mjs on a free port), real SQLite files, real HTTP.
// The bridge is killed hard (SIGKILL: no clean shutdown) and started again on the same data folder.
import { afterAll, describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { engine } from './bridge-helpers';
import { cleanup, freshDataDir, get, hardKill, post, previewAndRun, spent, startChild, waitFor } from './helpers/real-bridge';

const LONG = 120000;
const prompts = (n: number, tag = 'caption') => Array.from({ length: n }, (_, i) => `Write one ${tag} number ${i + 1} about small bags.`);

describe('REAL spending book across restarts', () => {
  afterAll(cleanup);

  it('1a: the total after a hard kill is identical, also after a second restart; a new call books on top', async () => {
    const dir = freshDataDir();
    let c = await startChild(dir);
    expect(c.output()).toMatch(/guard=true/); // the outbound guard was loaded first
    let sum = 0;
    for (const p of prompts(6)) {
      const { run } = await previewAndRun(c.port, p);
      expect(run.status).toBe(200);
      sum += run.json().result.costUsd;
    }
    const s1 = (await spent(c.port))!;
    expect(s1).toBeGreaterThan(0);
    expect(s1).toBeCloseTo(sum, 9);

    await hardKill(c);
    c = await startChild(dir);
    expect(await spent(c.port)).toBe(s1); // identical, bit for bit

    const { run } = await previewAndRun(c.port, 'Write one more caption after the restart.');
    expect(run.status).toBe(200);
    const s2 = (await spent(c.port))!;
    expect(s2).toBeCloseTo(s1 + run.json().result.costUsd, 9);

    await hardKill(c);
    c = await startChild(dir); // second restart
    expect(await spent(c.port)).toBe(s2);
    const st = (await get(c.port, '/store/status')).json();
    expect(st).toMatchObject({ available: true, integrity: true });
  }, LONG);

  it('1b: the day cap holds after a restart (a call that would pass it is refused and books nothing)', async () => {
    const dir = freshDataDir();
    // The stand-in reports 200000 input tokens = $0.40 per call (more than its estimate, below the $0.50 per-call cap).
    const env = { REAL_MOCK_USAGE: '{"inputTokens":200000,"outputTokens":0}' };
    let c = await startChild(dir, env);
    const caps = (await get(c.port, '/connector/status')).json().result.caps;
    expect(caps).toEqual({ perCallUsd: 0.5, perDayUsd: 2 });
    for (const p of prompts(5, 'headline')) {
      const { run } = await previewAndRun(c.port, p);
      expect(run.status).toBe(200);
      expect(run.json().result.costUsd).toBe(0.4);
    }
    const before = (await spent(c.port))!;
    expect(before).toBeCloseTo(2.0, 6); // booked at the real figure: 5 x $0.40
    // a 6th call is refused in the same process ...
    const sixth = await previewAndRun(c.port, 'Write a sixth headline.');
    expect(sixth.run.status).toBe(429);
    expect(sixth.run.json().error.code).toBe('cap-reached');
    expect(await spent(c.port)).toBe(before);

    await hardKill(c);
    // ... and after the restart, even without the extra-usage switch (so even a tiny call is refused)
    c = await startChild(dir);
    expect(await spent(c.port)).toBe(before);
    const after = await previewAndRun(c.port, 'Write a tiny caption.');
    expect(after.run.status).toBe(429);
    expect(after.run.json().error).toMatchObject({ code: 'cap-reached' });
    expect(after.run.json().error.message).toMatch(/per-day cap/);
    expect(await spent(c.port)).toBe(before);
  }, LONG);

  it('1c: a cost above the estimate is booked at the real figure and kept after a restart; a call above the per-call cap is discarded but still booked', async () => {
    const dirA = freshDataDir();
    let c = await startChild(dirA, { REAL_MOCK_USAGE: '{"inputTokens":100000,"outputTokens":0}' }); // real $0.20
    const { preview, run } = await previewAndRun(c.port, 'Write one caption about real cost.');
    expect(run.status).toBe(200);
    expect(preview.maxCostUsd).toBeLessThan(0.05);
    expect(run.json().result.costUsd).toBe(0.2);
    expect(await spent(c.port)).toBe(0.2); // the estimate was replaced by the larger real figure
    await hardKill(c);
    c = await startChild(dirA);
    expect(await spent(c.port)).toBe(0.2);

    const dirB = freshDataDir();
    c = await startChild(dirB, { REAL_MOCK_USAGE: '{"inputTokens":300000,"outputTokens":0}' }); // real $0.60 > $0.50 per call
    const big = await previewAndRun(c.port, 'Write one caption about a call that costs too much.');
    expect(big.run.status).toBe(400); // result discarded: "A limit was passed"
    expect(big.run.body).not.toMatch(/SIMULATED/); // the discarded reply is never shown
    expect(await spent(c.port)).toBeCloseTo(0.6, 9); // still booked, never under-counted
    await hardKill(c);
    c = await startChild(dirB);
    expect(await spent(c.port)).toBeCloseTo(0.6, 9);
  }, LONG);

  it('1d: killed DURING a run: the spend booked before the call is never lost (fail-closed), and the approval does not survive', async () => {
    const dir = freshDataDir();
    let c = await startChild(dir, { REAL_SLOW_MS: '5000' }); // the stand-in waits 5 s before it answers
    const first = await previewAndRun(c.port, 'Write one caption before the kill (this one finishes).');
    expect(first.run.status).toBe(200);
    const baseline = (await spent(c.port))!;

    const prompt = 'Write one caption that will be cut off.';
    const pv = (await post(c.port, '/connector/preview', { prompt })).json().result;
    const inFlight = post(c.port, '/connector/run', { prompt, approvedHash: pv.hash }).catch((e) => e); // never answered
    await waitFor(async () => ((await spent(c.port)) ?? 0) > baseline); // the reservation is saved before anything is sent
    const reserved = (await spent(c.port))!;
    expect(reserved).toBeCloseTo(baseline + pv.maxCostUsd, 9);

    // a second call while one is running is refused as busy
    const pv2 = (await post(c.port, '/connector/preview', { prompt: 'Second call while busy.' })).json().result;
    const busy = await post(c.port, '/connector/run', { prompt: 'Second call while busy.', approvedHash: pv2.hash });
    expect(busy.status).toBe(429);
    expect(busy.json().error.code).toBe('busy');

    await hardKill(c);
    await inFlight; // the cut-off request ended with an error, not an answer

    c = await startChild(dir);
    expect(await spent(c.port)).toBe(reserved); // fail-closed: the maximum stays booked
    expect((await spent(c.port))!).toBeGreaterThanOrEqual(baseline + pv.maxCostUsd - 1e-12);
    const st = (await get(c.port, '/store/status')).json();
    expect(st).toMatchObject({ available: true, integrity: true });
    expect(st.audit.ok).toBe(true);
    // an approval from before the kill is gone (kept in memory only): replay after a restart is refused
    const replay = await post(c.port, '/connector/run', { prompt, approvedHash: pv.hash });
    expect(replay.status).toBe(403);
    expect(await spent(c.port)).toBe(reserved);
  }, LONG);

  it('1e: a restore never lowers the spend, also across a restart after the restore', async () => {
    const dir = freshDataDir();
    let c = await startChild(dir);
    expect((await post(c.port, '/projects/create', { name: 'Before backup' })).status).toBe(200);
    for (const p of prompts(2)) expect((await previewAndRun(c.port, p)).run.status).toBe(200);
    const s1 = (await spent(c.port))!;
    const backup = (await post(c.port, '/store/backup', {})).json().backup.file as string;
    expect((await post(c.port, '/projects/create', { name: 'After backup' })).status).toBe(200);
    for (const p of prompts(3, 'slogan')) expect((await previewAndRun(c.port, p)).run.status).toBe(200);
    const s2 = (await spent(c.port))!;
    expect(s2).toBeGreaterThan(s1);

    const restored = await post(c.port, '/store/restore', { file: backup });
    expect(restored.status).toBe(200);
    // the data went back (one project) but the spending book did not go back in time
    const names = (await get(c.port, '/projects')).json().projects.map((p: any) => p.name);
    expect(names).toEqual(['Before backup']);
    expect(await spent(c.port)).toBe(s2);
    expect((await get(c.port, '/audit')).json().chain.ok).toBe(true);

    await hardKill(c);
    c = await startChild(dir);
    expect(await spent(c.port)).toBe(s2);
    expect((await get(c.port, '/store/status')).json()).toMatchObject({ available: true, integrity: true, audit: { ok: true } });
    // and the cap arithmetic still uses s2: a new call books on top of it
    const { run } = await previewAndRun(c.port, 'Write one caption after restore and restart.');
    expect(run.status).toBe(200);
    expect((await spent(c.port))!).toBeGreaterThan(s2);
  }, LONG);

  it('1f (engine level, real SQLite file): per-call cap, per-day cap, hard-cap ceilings, and the book after reopening the file', () => {
    const dir = freshDataDir();
    const file = join(dir, 'engine-ledger.db').replaceAll('\\', '/');
    const out = engine<any>(`
      const { openChecked } = await mod('src/store/store.mjs');
      const { createConnector } = await mod('src/connector/connector.mjs');
      const { createMockProvider } = await mod('src/connector/mock-provider.mjs');
      const { resolveCaps, HARD_CAPS, DEFAULT_CAPS } = await mod('src/connector/spending.mjs');
      const refused = (caps) => { try { resolveCaps(caps); return null; } catch (e) { return e.message; } };
      const result = { hard: HARD_CAPS, defaults: DEFAULT_CAPS };
      result.ceilings = {
        callAbove: refused({ perCallUsd: 2.01 }), dayAbove: refused({ perDayUsd: 5.01 }), zero: refused({ perDayUsd: 0 }), negative: refused({ perCallUsd: -1 }),
        nan: refused({ perDayUsd: NaN }), unknown: refused({ secret: 1 }), callAboveDay: refused({ perCallUsd: 1, perDayUsd: 0.5 }),
        atCeiling: refused({ perCallUsd: 2, perDayUsd: 5 }),
      };
      const open = () => { const s = openChecked(input.file); return { s, ledger: { load: (d) => s.spentOn(d), save: (d, u) => s.setSpent(d, u) } }; };
      const mk = (ledger, caps, usage) => createConnector({ adapter: createMockProvider(usage ? { usage } : {}), approve: async () => true, caps, ledger });
      const tryCall = async (c, p) => { try { const r = await c.request(p); return { ok: true, cost: r.costUsd }; } catch (e) { return { ok: false, message: e.message }; } };
      // per-call cap: the estimate is above $0.001, so the call is refused and nothing is booked
      let { s, ledger } = open();
      result.perCall = await tryCall(mk(ledger, { perCallUsd: 0.001, perDayUsd: 1 }), 'hello there');
      result.perCallSpent = mk(ledger, { perCallUsd: 0.001, perDayUsd: 1 }).status().spentTodayUsd;
      // per-day cap $0.05: each call really costs $0.02 (10000 input tokens)
      const usage = { inputTokens: 10000, outputTokens: 0 };
      let c = mk(ledger, { perCallUsd: 0.05, perDayUsd: 0.05 }, usage);
      result.day = [await tryCall(c, 'one'), await tryCall(c, 'two'), await tryCall(c, 'three')];
      result.spentBefore = c.status().spentTodayUsd;
      s.close();
      // reopen the same file: a new connector with a new process-level book sees the same total
      ({ s, ledger } = open());
      c = mk(ledger, { perCallUsd: 0.05, perDayUsd: 0.05 }, usage);
      result.spentAfter = c.status().spentTodayUsd;
      result.afterReopen = await tryCall(c, 'four');
      s.close();
      return result;
    `, { file });
    expect(out.hard).toEqual({ perCallUsd: 2, perDayUsd: 5 });
    expect(out.defaults).toEqual({ perCallUsd: 0.5, perDayUsd: 2 });
    expect(out.ceilings.callAbove).toMatch(/at most 2/);
    expect(out.ceilings.dayAbove).toMatch(/at most 5/);
    for (const k of ['zero', 'negative', 'nan', 'unknown', 'callAboveDay']) expect(out.ceilings[k], k).toEqual(expect.any(String));
    expect(out.ceilings.atCeiling).toBeNull();
    expect(out.perCall.ok).toBe(false);
    expect(out.perCall.message).toMatch(/per-call cap/);
    expect(out.perCallSpent).toBe(0);
    expect(out.day.map((d: any) => d.ok)).toEqual([true, true, false]);
    expect(out.day[2].message).toMatch(/per-day cap/);
    expect(out.spentBefore).toBeCloseTo(0.04, 9);
    expect(out.spentAfter).toBe(out.spentBefore);
    expect(out.afterReopen.ok).toBe(false);
    writeFileSync(join(dir, 'done.txt'), 'ok');
  }, LONG);
});
