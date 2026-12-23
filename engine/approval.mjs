// Asking the owner. Anything other than a clear "approve" typed by a person in
// a terminal means no.

import { createInterface } from 'node:readline/promises';
import { PRICES } from './estimate.mjs';

const range = ([low, high], unit = '') =>
  `${low.toLocaleString('en-US')} to ${high.toLocaleString('en-US')}${unit}`;

export function describe(request) {
  const { estimate: e, limits } = request;
  const lines = [
    {
      run: 'RESEARCH RUN - approval needed',
      revision: 'EXTRA ROUND - approval needed',
    }[request.type],
    '',
    `Agents (${request.agents.length}): ${request.agents.join(', ')}`,
    `Model: ${request.model}`,
    '',
    'Estimate (guesses, not measured yet):',
    `  Agent calls:    ${e.calls}`,
    `  Tokens:         ${range(e.tokens)}`,
    `  Time:           ${range(e.minutes, ' minutes')}`,
    `  Web searches:   ${e.searches[1]}`,
    '  Page reads:     switched off (safety setting)',
    `  Potential cost: $${e.costUsd[0].toFixed(2)} to $${e.costUsd[1].toFixed(2)} at API prices of ${PRICES.checked}`,
    '                  (under a subscription this uses your plan limits instead)',
    '',
    `Stops at: ${limits.maxCalls} calls, ${limits.maxWebSearches} searches, ${limits.maxPageReads} page reads,`,
    `          ${limits.maxTokens.toLocaleString('en-US')} tokens, $${limits.maxCostUsd}, ${limits.maxMinutes} minutes`,
  ];
  if (e.mayStopEarly.length) {
    lines.push(`WARNING: the run may stop before finishing (${e.mayStopEarly.join(', ')}).`);
  }
  if (request.queries) {
    lines.push('', request.queries.length
      ? 'Approving also approves sending EXACTLY these searches, and no others:'
      : 'No searches will be sent.');
    lines.push(...request.queries.map((query, i) => `  ${i + 1}. ${query}`));
  }
  if (request.objections) {
    lines.push('', 'Why:', ...request.objections.map((o) => `  - ${o.severity}: ${o.objection}`));
  }
  if (request.used) {
    lines.push(`Used so far: ${request.used.calls} calls, ${request.used.tokens} tokens, `
      + `${request.used.searches} searches, $${request.used.costUsd.toFixed(2)}`);
  }
  return lines.join('\n');
}

export async function askInTerminal(request, { input = process.stdin, output = process.stdout } = {}) {
  output.write(`\n${describe(request)}\n\n`);
  if (!input.isTTY) {
    output.write('No person at a terminal, so the answer is no.\n');
    return false;
  }
  const terminal = createInterface({ input, output });
  try {
    const typed = await terminal.question('Type "approve" to continue, anything else to stop: ');
    return typed.trim() === 'approve';
  } finally {
    terminal.close();
  }
}
