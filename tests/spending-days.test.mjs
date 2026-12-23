// The spending book on the real store, across restarts, day changes and the day cap
// (mock only, temp files only). Totals are compared exactly, not just "saved".
import './no-network.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSpendingBook } from '../src/connector/spending.mjs';
import { openStore } from '../src/store/store.mjs';

const ledgerOf = (store) => ({ load: (d) => store.spentOn(d), save: (d, v) => store.setSpent(d, v) });
const clock = (iso) => { let t = new Date(iso); return { now: () => t, set: (x) => { t = new Date(x); } }; };

test('totals after a restart are exactly the totals before it (real store file, closed and reopened)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aic-days-'));
  try {
    const file = join(dir, 'c.db');
    const c = clock('2026-12-13T10:00:00Z');
    let store = openStore(file);
    let book = createSpendingBook({ ledger: ledgerOf(store), now: c.now });
    book.reserve(0.31).settle(0.0123);
    book.reserve(0.4).settle(0.4);
    const before = book.spentToday();
    store.close();
    store = openStore(file); // a new process would do exactly this
    book = createSpendingBook({ ledger: ledgerOf(store), now: c.now });
    assert.equal(book.spentToday(), before);
    assert.equal(2 - book.spentToday(), 2 - before); // the remaining cap is the same too
    store.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('day rollover: a new UTC day starts at 0, the old day stays on record, and going back reads the old total', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aic-days-'));
  try {
    const c = clock('2026-12-13T23:59:00Z');
    const store = openStore(join(dir, 'c.db'));
    const book = createSpendingBook({ ledger: ledgerOf(store), now: c.now });
    book.reserve(0.5).settle(0.5);
    book.reserve(0.5).settle(0.5);
    book.reserve(0.5).settle(0.5);
    book.reserve(0.5).settle(0.5);
    assert.throws(() => book.reserve(0.1), /per-day cap of \$2 would be passed/); // day 1 is full
    c.set('2026-12-14T00:01:00Z');
    assert.equal(book.spentToday(), 0);
    book.reserve(0.5).settle(0.25); // day 2 works again
    assert.equal(book.spentToday(), 0.25);
    assert.deepEqual(store.spending(), [{ day: '2026-12-13', usd: 2 }, { day: '2026-12-14', usd: 0.25 }]);
    c.set('2026-12-13T23:59:59Z');
    assert.equal(book.spentToday(), 2);
    store.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('cap ceiling: the total never passes the day cap, also across a restart, and a refused call books nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aic-days-'));
  try {
    const file = join(dir, 'c.db');
    const c = clock('2026-12-13T10:00:00Z');
    let store = openStore(file);
    store.setSpent('2026-12-13', 1.9);
    store.close();
    store = openStore(file);
    const book = createSpendingBook({ ledger: ledgerOf(store), now: c.now });
    assert.throws(() => book.reserve(0.2), /would be passed/);
    assert.equal(book.spentToday(), 1.9); // nothing booked by the refusal
    book.reserve(0.1).settle(0.1); // exactly to the cap is allowed
    assert.equal(book.spentToday(), 2);
    assert.throws(() => book.reserve(0.0001), /would be passed/);
    store.close();
    store = openStore(file);
    assert.equal(createSpendingBook({ ledger: ledgerOf(store), now: c.now }).spentToday(), 2);
    store.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
