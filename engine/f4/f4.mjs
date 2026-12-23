// F4 test tools.
//
//   node engine/f4/f4.mjs check        Stage 0: write down and scan what would be sent
//   node engine/f4/f4.mjs isolation    is the computer cut off? (starts nothing else)
//   node engine/f4/f4.mjs stage <1-5>  refused unless that stage is approved
//   node engine/f4/f4.mjs sandbox <probe|stage1>  build the sandbox folder
//   (sandbox-probe and sandbox-stage1 run only inside the sandbox)
//
// Option: --out <folder> (default data/f4, which Git never saves)

import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { check, runStage } from './stages.mjs';
import { networkProblems } from '../isolation.mjs';
import { buildSandbox, probe, setUpMarkers } from './sandbox.mjs';
import { neutralRoot } from '../workspace.mjs';
import { homedir } from 'node:os';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' } } });
  const folder = values.out ?? fileURLToPath(new URL('../../data/f4/', import.meta.url));
  const [command, stage] = positionals;
  if (command === 'check') {
    const result = await check(folder);
    for (const brief of result.briefs) {
      console.log(`Brief ${brief.name}: ${brief.calls.length} calls written down. `
        + `Scan: ${brief.findings.join(', ') || 'nothing found'}.`);
    }
    console.log(`Instructions fingerprint: ${result.fingerprint.slice(0, 16)}`);
    console.log('No AI was called and no program was started.');
    if (!result.clean) process.exitCode = 1;
  } else if (command === 'isolation') {
    const problems = await networkProblems();
    console.log(problems.length
      ? `NOT isolated: ${problems.join('; ')}.`
      : 'Isolated: no route to the internet and no connected network adapter.');
    if (problems.length) process.exitCode = 1;
  } else if (command === 'sandbox') {
    const root = fileURLToPath(new URL('../../', import.meta.url));
    const claude = execFileSync('where.exe', ['claude'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
    const file = buildSandbox({
      root, folder: path.join(folder, 'sandbox'), programs: [process.execPath, claude], mode: stage,
    });
    console.log(`Built. Nothing was started. Sandbox file: ${file}`);
  } else if (command === 'sandbox-probe') {
    const report = await probe(folder);
    console.log(report.problems.length ? `NOT isolated: ${report.problems.join('; ')}.` : 'Isolated.');
    if (report.problems.length) process.exitCode = 1;
  } else if (command === 'stage' || command === 'sandbox-stage1') {
    if (command === 'sandbox-stage1') setUpMarkers(homedir(), neutralRoot());
    const number = command === 'stage' ? Number(stage) : 1;
    const results = await runStage(number, folder);
    if (!results) console.log('Not approved. Nothing was run.');
    else if (number === 1) {
      for (const run of results.results) {
        console.log(`\n${run.emptyConfig ? 'Empty settings folder' : 'Your normal settings folder'}:`);
        console.log(`  Requests recorded: ${run.requests.length}`);
        console.log(`  Real sign-in sent: ${run.requests.some((r) => r.realCredentialSent) ? 'YES - STOP' : 'no'}`);
        console.log(`  Other places tried: ${run.refused.join(', ') || 'none recorded'}`);
        console.log(`  Scan: ${[...new Set(run.requests.flatMap((r) => r.findings))].join(', ') || 'nothing found'}`);
        for (const error of run.errors) console.log(`  Note: ${error}`);
      }
      if (results.failure) {
        console.log(`\nSTOPPED: ${results.failure}`);
        process.exitCode = 1;
      }
      console.log(`\nSaved in ${folder}. You can reconnect now.`);
    }
  } else {
    throw new Error('Use: node engine/f4/f4.mjs check | isolation | sandbox <probe|stage1> | stage <1-5>');
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
