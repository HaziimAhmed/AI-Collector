// Files put in the private data folder must never reach Git.
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';

test('Git ignores files put in the private data folder', () => {
  const root = new URL('..', import.meta.url);
  // "check-ignore" fails (and so fails this test) if the file is not ignored.
  execFileSync('git', ['check-ignore', '-q', 'data/leads.csv'], { cwd: root });
  execFileSync('git', ['check-ignore', '-q', 'data/meta/report.xlsx'], { cwd: root });
});
