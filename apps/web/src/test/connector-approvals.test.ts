// Connector approvals are single-use, bound to the text and expire; the spending book is
// saved in the store, so a closed store stops the connector. Stand-in engine for the
// unit part, the real bridge on a free port for the rest. Invented data only.
import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { call, startHarness } from './bridge-helpers';
import { enginePresent, needEngine } from './engine-presence';
// @ts-expect-error plain JavaScript module without types
import { createConnectorRoutes, APPROVAL_TTL_MS } from '../../bridge/connector-routes.mjs';

type Routes = { POST: Record<string, (b: unknown) => unknown> };
const intel = (m: string) => Object.assign(new Error(m), { name: 'IntelError' });
// The stand-in names each text by its own hash, like the engine.
const hashOf = (p: string) => (p.length.toString(16) + 'f'.repeat(64)).slice(0, 64);
const stand = (complete: () => Promise<unknown> = async () => ({ text: 'SIMULATED' })) => ({
  createMockProvider: () => ({}),
  createConnector: ({ approve }: { approve: (s: { hash: string }) => Promise<boolean> }) => ({
    preview: (p: string) => ({ hash: hashOf(p), prompt: p }),
    request: async (p: string) => { if ((await approve({ hash: hashOf(p) })) !== true) throw intel('Not approved. Nothing was sent.'); return complete(); },
    status: () => ({}),
  }),
});

describe('connector approvals (stand-in engine, no server)', () => {
  it('a hash that was never previewed here is refused, even when it names the text', async () => {
    const r = createConnectorRoutes(stand()) as Routes;
    await expect(r.POST['/connector/run']({ prompt: 'abc', approvedHash: hashOf('abc') })).rejects.toMatchObject({ status: 403, code: 'not-approved' });
  });

  it('one preview approves one run; a replay is refused; a new preview approves again', async () => {
    const r = createConnectorRoutes(stand()) as Routes;
    r.POST['/connector/preview']({ prompt: 'abc' });
    await expect(r.POST['/connector/run']({ prompt: 'abc', approvedHash: hashOf('abc') })).resolves.toMatchObject({ engineFunction: 'connector.request' });
    await expect(r.POST['/connector/run']({ prompt: 'abc', approvedHash: hashOf('abc') })).rejects.toMatchObject({ status: 403, message: expect.stringMatching(/already used, has expired/) });
    r.POST['/connector/preview']({ prompt: 'abc' });
    await expect(r.POST['/connector/run']({ prompt: 'abc', approvedHash: hashOf('abc') })).resolves.toBeTruthy();
  });

  it('a hash for a different text is refused and does not use the approval up', async () => {
    const r = createConnectorRoutes(stand()) as Routes;
    r.POST['/connector/preview']({ prompt: 'abc' });
    await expect(r.POST['/connector/run']({ prompt: 'abcd', approvedHash: hashOf('abc') })).rejects.toMatchObject({ status: 403, message: expect.stringMatching(/different text/) });
    await expect(r.POST['/connector/run']({ prompt: 'abc', approvedHash: hashOf('abc') })).resolves.toBeTruthy();
  });

  it('an approval expires after 10 minutes', async () => {
    let t = 1_000_000;
    const r = createConnectorRoutes(stand(), { now: () => t }) as Routes;
    expect(APPROVAL_TTL_MS).toBe(600_000);
    r.POST['/connector/preview']({ prompt: 'abc' });
    t += APPROVAL_TTL_MS + 1;
    await expect(r.POST['/connector/run']({ prompt: 'abc', approvedHash: hashOf('abc') })).rejects.toMatchObject({ status: 403 });
    r.POST['/connector/preview']({ prompt: 'abc' });
    t += APPROVAL_TTL_MS - 1;
    await expect(r.POST['/connector/run']({ prompt: 'abc', approvedHash: hashOf('abc') })).resolves.toBeTruthy();
  });

  it('at most 20 approvals are open; the oldest goes first', async () => {
    const r = createConnectorRoutes(stand()) as Routes;
    const texts = Array.from({ length: 21 }, (_, i) => 'x'.repeat(i + 1));
    for (const p of texts) r.POST['/connector/preview']({ prompt: p });
    await expect(r.POST['/connector/run']({ prompt: texts[0], approvedHash: hashOf(texts[0]) })).rejects.toMatchObject({ status: 403 });
    await expect(r.POST['/connector/run']({ prompt: texts[20], approvedHash: hashOf(texts[20]) })).resolves.toBeTruthy();
  });

  it('a spending book that cannot be read or saved is 503 store-unavailable, not a cap or a crash', async () => {
    const r = createConnectorRoutes(stand(async () => { throw intel('The spending book is not available, so nothing was sent.'); })) as Routes;
    r.POST['/connector/preview']({ prompt: 'abc' });
    await expect(r.POST['/connector/run']({ prompt: 'abc', approvedHash: hashOf('abc') })).rejects.toMatchObject({ status: 503, code: 'store-unavailable' });
  });
});

const dirs: string[] = [];
const kids: Array<{ kill: () => void }> = [];
afterAll(() => { for (const k of kids) k.kill(); for (const d of dirs) { try { rmSync(d, { recursive: true, force: true }); } catch { /* temp */ } } });

describe.skipIf(!enginePresent)('connector and the store (real bridge, free port)', () => {
  it('while the store is closed, the connector sends nothing (503) and its status shows no spent amount', async (ctx) => {
    needEngine(ctx);
    const dir = mkdtempSync(join(tmpdir(), 'aic-conn-'));
    dirs.push(dir);
    writeFileSync(join(dir, 'collector.db'), 'this is not a database');
    const h = await startHarness({}, dir);
    kids.push(h.child);
    const post = (path: string, value: unknown) => call(h.port, { method: 'POST', path, body: JSON.stringify(value), headers: { 'Content-Type': 'application/json' } });
    const prompt = 'Write one short caption for an invented course.';
    const hash = (await post('/connector/preview', { prompt })).json().result.hash;
    const r = await post('/connector/run', { prompt, approvedHash: hash });
    expect(r.status).toBe(503);
    expect(r.json().error.code).toBe('store-unavailable');
    expect((await call(h.port, { path: '/connector/status' })).json().result).toMatchObject({ spentTodayUsd: null, live: false, keyHeld: false });
  });
});

describe('connector runs are audited without the text (stand-in engine)', () => {
  it('a done run and a refused run each write one record with the hash prefix, never the prompt', async () => {
    const records: { action: string; detail: Record<string, unknown> }[] = [];
    const ledger = { load: () => 0, save: () => {}, audit: (action: string, detail: Record<string, unknown>) => { records.push({ action, detail }); } };
    let fail = false;
    const r = createConnectorRoutes({
      createMockProvider: () => ({}),
      createConnector: ({ approve }: { approve: (s: { hash: string }) => Promise<boolean> }) => ({
        preview: (p: string) => ({ hash: hashOf(p), prompt: p, provider: 'mock', model: 'sonnet', simulated: true }),
        request: async (p: string) => {
          if ((await approve({ hash: hashOf(p) })) !== true) throw intel('Not approved. Nothing was sent.');
          if (fail) throw intel('The per-day cap would be passed. Nothing was sent.');
          return { text: 'SIMULATED', costUsd: 0.001, realCostUsd: 0, usage: { inputTokens: 3, outputTokens: 4 } };
        },
        status: () => ({}),
      }),
    }, { ledger }) as Routes & { POST: Record<string, (b: unknown) => unknown> };
    await r.POST['/connector/preview']({ prompt: 'secret words' });
    await r.POST['/connector/run']({ prompt: 'secret words', approvedHash: hashOf('secret words') });
    fail = true;
    await r.POST['/connector/preview']({ prompt: 'secret words' });
    await expect(r.POST['/connector/run']({ prompt: 'secret words', approvedHash: hashOf('secret words') })).rejects.toMatchObject({ status: 429 });
    expect(records.map((x) => [x.action, x.detail.outcome])).toEqual([['connector.run', 'done'], ['connector.run', 'refused']]);
    expect(records[0].detail).toMatchObject({ provider: 'mock', model: 'sonnet', simulated: true, realCostUsd: 0, inputTokens: 3, outputTokens: 4, hash: hashOf('secret words').slice(0, 16) });
    expect(JSON.stringify(records)).not.toContain('secret words');
  });
});
