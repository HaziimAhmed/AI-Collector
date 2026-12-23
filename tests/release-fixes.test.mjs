// Release fixes (bridge integration, final round): a saved spending book, the store's
// schema guard and its handle on a file that is not a database. Mock only, temp files only.
import './no-network.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSpendingBook } from '../src/connector/spending.mjs';
import { createConnector } from '../src/connector/connector.mjs';
import { createMockProvider } from '../src/connector/mock-provider.mjs';
import { openStore, openChecked, StoreError, SCHEMA_VERSION } from '../src/store/store.mjs';

const yes = async () => true;
const memoryLedger = () => { const m = new Map(); return { load: (d) => m.get(d), save: (d, v) => { m.set(d, v); }, m }; };
const tempDir = () => mkdtempSync(join(tmpdir(), 'aic-fix-'));

test('spending book with a ledger: every reservation is saved first, and a new book sees it (restart)', () => {
  const ledger = memoryLedger();
  const now = () => new Date('2026-12-13T10:00:00Z');
  const a = createSpendingBook({ ledger, now });
  a.reserve(0.4).settle(0.1);
  a.reserve(0.3); // never settled: the maximum stays booked
  assert.equal(ledger.m.get('2026-12-13'), 0.4);
  const b = createSpendingBook({ ledger, now }); // "after a restart"
  assert.equal(b.spentToday(), 0.4);
  b.reserve(0.5).settle(0.5);
  b.reserve(0.5).settle(0.5);
  b.reserve(0.5).settle(0.5);
  assert.throws(() => b.reserve(0.2), /per-day cap of \$2 would be passed/);
});

test('spending book: a ledger that cannot be read or saved refuses the call and books nothing', () => {
  const broken = { load: () => { throw new Error('closed'); }, save: () => { throw new Error('closed'); } };
  const book = createSpendingBook({ ledger: broken });
  assert.throws(() => book.reserve(0.1), /spending book is not available/);
  assert.equal(book.spentToday(), null);
  const readOnly = { load: () => 0, save: () => { throw new Error('disk full'); } };
  assert.throws(() => createSpendingBook({ ledger: readOnly }).reserve(0.1), /not available/);
  for (const bad of [-1, Number.NaN, 'x']) assert.throws(() => createSpendingBook({ ledger: { load: () => bad, save() {} } }).reserve(0.1), /not available/);
  assert.throws(() => createSpendingBook({ ledger: { load() {} } }), /needs load\(day\) and save\(day, usd\)/);
});

test('spending book: when the settle cannot be saved, the reserved maximum stays booked', () => {
  let fail = false;
  const ledger = memoryLedger();
  const flaky = { load: ledger.load, save: (d, v) => { if (fail) throw new Error('x'); ledger.save(d, v); } };
  const book = createSpendingBook({ ledger: flaky, now: () => new Date('2026-12-13T00:00:00Z') });
  const r = book.reserve(0.4);
  fail = true;
  r.settle(0.01);
  assert.equal(ledger.m.get('2026-12-13'), 0.4);
});

test('connector with a ledger: the day cap holds across two connectors on one saved book', async () => {
  const ledger = memoryLedger();
  const make = () => createConnector({ adapter: createMockProvider(), approve: yes, ledger, caps: { perCallUsd: 0.5, perDayUsd: 0.5 } });
  const prompt = 'x'.repeat(3900);
  const first = make();
  let runs = 0;
  for (;;) { try { await first.request(prompt); runs += 1; } catch (e) { assert.match(e.message, /cap/); break; } }
  assert.ok(runs > 0);
  const spent = first.status().spentTodayUsd;
  const second = make(); // restart
  assert.equal(second.status().spentTodayUsd, spent);
  await assert.rejects(second.request(prompt), /cap/);
});

test('store: the spending rows survive closing and reopening the file; bad days and amounts are refused', () => {
  const dir = tempDir();
  try {
    const file = join(dir, 'c.db');
    const s = openChecked(file);
    assert.equal(s.spentOn('2026-12-13'), 0);
    s.setSpent('2026-12-13', 0.25);
    s.setSpent('2026-12-13', 0.75);
    s.setSpent('2026-12-12', 0.5);
    assert.throws(() => s.setSpent('13/12/2026', 1), StoreError);
    assert.throws(() => s.setSpent('2026-12-13', -1), StoreError);
    assert.throws(() => s.spentOn("2026-12-13' OR 1=1"), StoreError);
    s.close();
    const again = openChecked(file);
    assert.equal(again.spentOn('2026-12-13'), 0.75);
    assert.deepEqual(again.spending(), [{ day: '2026-12-12', usd: 0.5 }, { day: '2026-12-13', usd: 0.75 }]);
    assert.equal(again.verifyAudit().ok, true);
    again.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('store schema guard: a file from a newer version (or with no valid version) is refused, and the file is released', () => {
  for (const value of ['99', String(SCHEMA_VERSION + 1), 'abc', '0']) {
    const dir = tempDir();
    const file = join(dir, 'c.db');
    const s = openStore(file);
    s._db.prepare("UPDATE meta SET value = ? WHERE key = 'schema_version'").run(value);
    s.close();
    assert.throws(() => openChecked(file), (e) => e instanceof StoreError && /newer version|no valid schema version/.test(e.message), value);
    rmSync(dir, { recursive: true }); // would fail on Windows if the refused file were still open
  }
});

test('store: a file that is not a database is refused and not left open (it can be deleted at once)', () => {
  const dir = tempDir();
  const file = join(dir, 'c.db');
  writeFileSync(file, 'this is not a database, just some invented text '.repeat(200));
  assert.throws(() => openChecked(file));
  rmSync(file); // EPERM/EBUSY on Windows before the fix
  rmSync(dir, { recursive: true });
});
