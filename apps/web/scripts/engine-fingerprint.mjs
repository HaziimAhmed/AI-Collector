// A hash of exactly the engine files that produce the saved samples.
// It replaces the old commit pin: in one repository every commit, even a change
// to a document, has a new commit hash, while this changes only with the engine code.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const FOLDERS = ['src/intel', 'src/modules/ads', 'src/orchestration'];
const FILES = ['engine/policy.mjs', 'engine/guard.mjs'];

export function engineFingerprint(root) {
  const list = [...FILES, ...FOLDERS.flatMap((dir) => readdirSync(join(root, dir)).filter((f) => /\.m?js$/.test(f)).map((f) => `${dir}/${f}`))].sort();
  const hash = createHash('sha256');
  // Windows and Linux checkouts may differ in line endings only.
  for (const file of list) hash.update(`${file}\0${readFileSync(join(root, file), 'utf8').replace(/\r\n/g, '\n')}\0`);
  return hash.digest('hex');
}
