// Preview or rehearse a research run. Neither calls any AI or writes any file.
//
//   node engine/cli.mjs preview  <brief.json> <pilot | standard | full | agent,agent>
//   node engine/cli.mjs rehearse <brief.json> <agents>
//
// Options: --model haiku|sonnet|opus  --max-calls  --max-minutes  --max-searches
//          --max-page-reads  --max-tokens  --max-cost

import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { loadFoundation } from './load.mjs';
import { makePlan } from './plan.mjs';
import { resolveLimits } from './limits.mjs';
import { estimate } from './estimate.mjs';
import { queriesFor } from './research.mjs';
import { askInTerminal, describe } from './approval.mjs';
import { runResearch } from './run.mjs';
import { rehearsalAdapter } from './adapters/rehearsal.mjs';
import { fromFile, missingFields } from '../src/modules/audience/answers.js';

const FLAGS = {
  'max-calls': 'maxCalls', 'max-minutes': 'maxMinutes', 'max-searches': 'maxWebSearches',
  'max-page-reads': 'maxPageReads', 'max-tokens': 'maxTokens', 'max-cost': 'maxCostUsd',
};

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries(['model', ...Object.keys(FLAGS)].map((name) => [name, { type: 'string' }])),
  });
  const [command, file, choice] = positionals;
  if (!['preview', 'rehearse'].includes(command) || !file) {
    throw new Error('Use: node engine/cli.mjs preview|rehearse <saved-brief.json> <agents>');
  }
  const brief = fromFile(readFileSync(file, 'utf8'));
  if (!brief) throw new Error('This is not a saved brief.');
  const missing = missingFields(brief);
  if (missing.length) throw new Error(`The brief is missing: ${missing.join(', ')}`);

  const model = values.model ?? 'sonnet';
  const given = Object.fromEntries(Object.entries(FLAGS)
    .filter(([flag]) => values[flag] !== undefined)
    .map(([flag, name]) => [name, values[flag].trim() ? Number(values[flag]) : NaN]));

  console.log('No AI is called. Live research is locked until F4.');
  console.log('Agents have no web tools. Only approved search lines can be sent; page reading is off.');
  if (command === 'preview') {
    const steps = makePlan(choice);
    const foundation = loadFoundation();
    const queries = steps.some((s) => foundation.get(s.agent).web)
      ? queriesFor(brief, given.maxWebSearches) : [];
    const limits = resolveLimits(given, steps.length + queries.length);
    const request = {
      type: 'run', agents: steps.map((s) => s.agent), model, limits, queries,
      estimate: estimate({ brief, steps, foundation, limits, model, queries: queries.length }),
    };
    console.log(`\n${describe(request)}`);
  } else {
    const report = await runResearch({
      brief, agents: choice, model, limits: given, adapter: rehearsalAdapter(), approve: askInTerminal,
    });
    console.log('\nREHEARSAL RESULT (invented usage numbers)');
    console.log(`Agents run: ${report.agentsRun.join(', ') || 'none'}`);
    console.log(`Used: ${report.totals.calls} calls, ${report.totals.tokens} tokens, `
      + `${report.totals.searches} searches, $${report.totals.costUsd.toFixed(2)}`);
    console.log(`Checked by verifier: ${report.verified ? 'yes' : 'no'}. `
      + `Challenged: ${report.challenged ? 'yes' : 'no'}.`);
    for (const line of [report.stopped, ...report.notes].filter(Boolean)) console.log(line);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
