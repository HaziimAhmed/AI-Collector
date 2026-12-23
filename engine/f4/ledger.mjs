// What F4 has spent so far, and whether a failure has stopped it.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

export const F4_CEILING_USD = 8;

export function ledger(folder) {
  const file = path.join(folder, 'ledger.json');
  const read = () => {
    try {
      return JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return { spentUsd: 0, halted: '' };
      throw new Error('The F4 spending record cannot be read, so nothing may run.');
    }
  };
  const write = (state) => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(file, JSON.stringify(state, null, 2));
  };
  return {
    read,
    remaining() {
      const state = read();
      if (state.halted) throw new Error(`F4 is stopped: ${state.halted}`);
      const left = F4_CEILING_USD - state.spentUsd;
      if (!(left > 0)) throw new Error('F4 has reached its spending ceiling.');
      return left;
    },
    spend(usd) {
      const state = read();
      state.spentUsd += Number.isFinite(usd) ? usd : F4_CEILING_USD;
      write(state);
    },
    halt(reason) { write({ ...read(), halted: reason }); },
  };
}
