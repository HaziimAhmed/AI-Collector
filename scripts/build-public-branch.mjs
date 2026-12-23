// Builds the local branch `release/public`: one new commit on top of what GitHub
// already has, without internal notes and without the older commits' e-mail address.
// It checks the result and stops if anything personal is found. It NEVER pushes.
//
//   node scripts/build-public-branch.mjs [message] [branch-to-continue]
//
// It publishes HEAD. The defaults suit the first time; later, give a short message and the
// branch on GitHub to continue from, for example origin/integration/consolidation.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BRANCH = 'release/public';
const [MESSAGE = 'AI-Collector: engine, bridge and web app in one repository', BASE = 'origin/main'] = process.argv.slice(2);
const NAME = 'HaziimAhmed', EMAIL = 'HaziimAhmed@users.noreply.github.com';
/** Internal notes and test records. The rest of the repository is published. */
const LEAVE_OUT = ['memory', 'docs/history', 'docs/f4-score-sheet.md', 'docs/f4-stage2-handoff.md', 'docs/f4-test-plan.md',
  'docs/foundation/security-boundaries.md'];
/** Invented addresses and folders used by tests are allowed; anything else is not. */
const INVENTED = /@(?:[\w-]+\.)*(?:example|test|invalid|localhost)\b|@(?:[\w-]+\.)*example\.(?:com|org|net|test)\b|@users\.noreply\.github\.com|<noreply@anthropic\.com$|noreply@anthropic\.com$|@b\.(?:org|co)$|@x\.org$/i;

const temp = mkdtempSync(join(tmpdir(), 'aic-public-'));
const env = { ...process.env, GIT_INDEX_FILE: join(temp, 'index'), GIT_AUTHOR_NAME: NAME, GIT_AUTHOR_EMAIL: EMAIL, GIT_COMMITTER_NAME: NAME, GIT_COMMITTER_EMAIL: EMAIL };
const git = (...args) => execFileSync('git', args, { env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();
const grep = (tree, pattern) => { try { return git('grep', '-nIoE', pattern, tree).split('\n'); } catch (e) { if (e.status === 1) return []; throw e; } };

try {
  process.chdir(git('rev-parse', '--show-toplevel'));
  const source = git('rev-parse', '--verify', 'HEAD^{commit}');
  git('read-tree', source);
  git('rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', ...LEAVE_OUT);
  const tree = git('write-tree');

  const files = git('ls-tree', '-r', '--name-only', tree).split('\n');
  const problems = [
    ...files.filter((f) => /(^|\/)(\.env(?!\.example)[^/]*|[^/]+\.(key|pem|pfx|db))$/i.test(f) || (f.startsWith('data/') && f !== 'data/README.md')).map((f) => `private file: ${f}`),
    ...grep(tree, '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\\.[A-Za-z0-9.-]+[A-Za-z]').filter((l) => !INVENTED.test(l) && !/package-lock\.json/.test(l)).map((l) => `e-mail: ${l}`),
    ...grep(tree, '(sk-ant-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|-----BEGIN [A-Z ]*PRIVATE KEY)').filter((l) => !/INVENTED|EXAMPLE|FAKE|TEST|sk-ant-dummy-key-for-the-local-recorder$/i.test(l)).map((l) => `key-like text: ${l}`),
    ...grep(tree, '[A-Za-z]:\\\\+Users\\\\+[A-Za-z0-9._-]+').filter((l) => !/Users\\+(someone|owner|x|name)$/i.test(l)).map((l) => `personal folder: ${l}`),
  ].map((p) => p.replace(`${tree}:`, ''));
  if (problems.length) { console.error(`STOPPED. Nothing was created. ${problems.length} thing(s) to look at:\n${problems.slice(0, 40).join('\n')}`); process.exitCode = 1; } else {
    const commit = git('commit-tree', tree, '-p', git('rev-parse', '--verify', BASE), '-m', `${MESSAGE}\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`);
    git('update-ref', `refs/heads/${BRANCH}`, commit);
    console.log(`${BRANCH} = ${commit.slice(0, 7)} (${files.length} files, on top of ${BASE}). Not pushed.`);
  }
} finally { rmSync(temp, { recursive: true, force: true }); }
