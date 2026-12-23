// Runs the bridge contract in strict mode (docs/BRIDGE-CONTRACT.md) against this app's own bridge.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const file = resolve(fileURLToPath(new URL('.', import.meta.url)), '../contract/bridge-contract.check.mjs');
const r = spawnSync(process.execPath, ['--test', file], { stdio: 'inherit', env: { ...process.env, CONTRACT_STRICT: '1' } });
process.exit(r.status ?? 1);
