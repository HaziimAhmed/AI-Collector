// Runs the engine contract tests with REQUIRE_ENGINE=1: a missing engine
// repository FAILS here instead of being skipped.
import { spawnSync } from 'node:child_process';

const files = ['src/test/engine-contract.test.ts', 'src/test/engine-parity.test.ts', 'src/test/engine-samples.test.ts'];
const r = spawnSync('npx', ['vitest', 'run', ...files], { stdio: 'inherit', shell: true, env: { ...process.env, REQUIRE_ENGINE: '1' } });
process.exit(r.status ?? 1);
