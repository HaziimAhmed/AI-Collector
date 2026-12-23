// The bridge reads the engine's commit from .git files, without starting git.
// It must work in a normal clone, a detached checkout and a linked worktree.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript module without types
import { readEngineCommit } from '../../bridge/engine-access.mjs';

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

describe('engine commit reader', () => {
  let base = '';
  let main = '';
  let head = '';
  beforeAll(() => {
    base = mkdtempSync(join(tmpdir(), 'engine-commit-'));
    main = join(base, 'main');
    git(base, 'init', '-q', '-b', 'main', main);
    writeFileSync(join(main, 'a.txt'), 'a');
    git(main, 'add', '.');
    git(main, 'commit', '-q', '-m', 'one');
    head = git(main, 'rev-parse', 'HEAD');
  });
  afterAll(() => { rmSync(base, { recursive: true, force: true }); });

  it('reads a normal clone', () => {
    expect(readEngineCommit(main)).toEqual({ commit: head, branch: 'main', problem: null });
  });
  it('reads a linked worktree, whose branches live in the main .git folder', () => {
    const tree = join(base, 'tree');
    git(main, 'worktree', 'add', '-q', '-b', 'feature/x', tree);
    expect(readEngineCommit(tree)).toEqual({ commit: head, branch: 'feature/x', problem: null });
  });
  it('reads packed branches', () => {
    git(main, 'pack-refs', '--all');
    expect(readEngineCommit(main)).toEqual({ commit: head, branch: 'main', problem: null });
    expect(readEngineCommit(join(base, 'tree')).commit).toBe(head);
  });
  it('reads a detached checkout', () => {
    git(main, 'checkout', '-q', '--detach');
    expect(readEngineCommit(main)).toEqual({ commit: head, branch: null, problem: null });
  });
});
