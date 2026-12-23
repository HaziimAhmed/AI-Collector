// Where temporary run folders are made. The path must not name the person or the
// computer, because the program may include its working folder in a request.

import { mkdirSync } from 'node:fs';
import { homedir, hostname, userInfo } from 'node:os';
import path from 'node:path';

export const privateNames = () => [userInfo().username, path.basename(homedir()), hostname()]
  .filter((name) => name && name.length > 2);

export function neutralRoot(base = process.platform === 'win32'
  ? process.env.ProgramData ?? 'C:\\ProgramData' : '/var/tmp') {
  const root = path.join(base, 'isolated-runs');
  const lower = root.toLowerCase();
  if (privateNames().some((name) => lower.includes(name.toLowerCase()))) {
    throw new Error('The folder for runs would contain your user or computer name.');
  }
  mkdirSync(root, { recursive: true });
  return root;
}
