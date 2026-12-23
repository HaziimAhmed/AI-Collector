// Small helpers for the connector tests: a temporary vault and a clock you can move.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { createVault } from './vault.mjs';

export function makeClock(start = Date.UTC(2026, 0, 1)) {
  let t = start;
  return { now: () => t, advance: (ms) => { t += ms; }, set: (v) => { t = v; } };
}

export function makeTempVault({ now } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'conn-test-'));
  const file = path.join(dir, 'vault.json');
  const masterKey = randomBytes(32);
  const vault = createVault({ file, masterKey, now });
  return { dir, file, masterKey, vault, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
