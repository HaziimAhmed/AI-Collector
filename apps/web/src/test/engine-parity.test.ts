// Compares the app's copy of the role registry with the real engine file, when
// the engine is in this repository (it always is, unless apps/web was copied out alone).
// Read-only: a separate Node process imports the registry and prints it as JSON.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ROLES, TASKS } from '@/api/registry';
import { ENGINE_ROOT, needEngine } from './engine-presence';

const enginePath = resolve(ENGINE_ROOT, 'src/orchestration/registry.mjs');

function readEngineRegistry() {
  const script = `import(${JSON.stringify(pathToFileURL(enginePath).href)}).then((m) => process.stdout.write(JSON.stringify({ ROLES: m.ROLES, TASKS: m.TASKS, LOCKED: m.LOCKED })))`;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' }));
}

describe('registry matches the engine (src/orchestration/registry.mjs)', () => {
  it('has the same roles, links, permissions and tasks', (ctx) => {
    needEngine(ctx);
    const engine = readEngineRegistry();
    expect(Object.keys(ROLES).sort()).toEqual(Object.keys(engine.ROLES).sort());
    for (const [id, role] of Object.entries(engine.ROLES) as [keyof typeof ROLES, Record<string, unknown>][]) {
      const mine = ROLES[id];
      for (const key of ['source', 'agent', 'also', 'skill', 'runner', 'needs', 'after', 'reads', 'outputType', 'reviews', 'job'] as const) {
        expect(mine[key], `${id}.${key}`).toEqual(role[key]);
      }
      expect(mine.permissions).toEqual(engine.LOCKED);
    }
    expect(TASKS).toEqual(engine.TASKS);
  });
});
