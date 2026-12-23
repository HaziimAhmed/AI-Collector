// Runs a command. If it fails, the end of its output is repeated as a note on the pull
// request, which anyone can read (the full log needs a GitHub sign-in).
// Used only by .github/workflows/check.yml:
//
//   node scripts/github-note-on-failure.mjs "npm run test:engine"
import { spawn } from 'node:child_process';

const command = process.argv[2];
const encode = (text) => text.replace(/%/g, '%25').replace(/\r/g, '').replace(/\n/g, '%0A');
const child = spawn(command, { shell: true, stdio: ['ignore', 'pipe', 'pipe'] });

let output = '';
for (const [from, to] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
  from.setEncoding('utf8').on('data', (part) => { to.write(part); output = (output + part).slice(-30_000); });
}
child.on('close', (code) => {
  process.exitCode = code ?? 1;
  if (code === 0) return;
  const end = output.replace(/\x1b\[[0-9;]*m/g, '').trimEnd().split('\n').slice(-70).join('\n');
  console.log(`\n::error title=${encode(command).replace(/:/g, '%3A').replace(/,/g, '%2C')}::${encode(end)}`);
});
