// Shared by the tests that compare the app with the real engine repository.
//
// When the engine folder is missing those tests are SKIPPED, never passed, and
// the run prints a warning. Set REQUIRE_ENGINE=1 (npm run test:contract does) to
// make a missing engine a failure, so a skip can never count as verification.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// AI_COLLECTOR_ENGINE can point elsewhere (used to prove the missing-engine path).
export const ENGINE_ROOT = process.env.AI_COLLECTOR_ENGINE ? resolve(process.env.AI_COLLECTOR_ENGINE) : resolve(__dirname, '../../../..');
export const enginePresent = existsSync(resolve(ENGINE_ROOT, 'src/intel/contract.mjs'));
export const engineRequired = process.env.REQUIRE_ENGINE === '1';

export const ENGINE_MISSING = `ENGINE REPOSITORY MISSING at ${ENGINE_ROOT}: engine contract tests were SKIPPED, not verified.`;

let warned = false;

/** Call at the top of an engine test: fails when required, skips (with a note) otherwise. */
export function needEngine(ctx: { skip: (note?: string) => void }) {
  if (enginePresent) return;
  if (engineRequired) throw new Error(ENGINE_MISSING);
  if (!warned) { warned = true; process.stderr.write(`\n*** ${ENGINE_MISSING} Run npm run test:contract to make this a failure. ***\n`); }
  ctx.skip(ENGINE_MISSING);
}

