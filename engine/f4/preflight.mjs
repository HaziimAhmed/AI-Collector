// Stage 0 check, and the same check before every later run: write down exactly
// what our code would hand over, and scan it. No AI, no program, no network.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runResearch } from '../run.mjs';
import { loadFoundation } from '../load.mjs';
import { APPROVED_QUERIES } from '../queries.mjs';
import { SEARCH_INSTRUCTIONS } from '../adapters/claude-code.mjs';
import { fromFile } from '../../src/modules/audience/answers.js';
import { scan } from './scan.mjs';

export const loadBrief = (name) => fromFile(
  readFileSync(new URL(`../synthetic/${name}`, import.meta.url), 'utf8'));

export const instructionsFingerprint = () => createHash('sha256')
  .update([...loadFoundation().values()].map((a) => a.instructions).join('\n') + SEARCH_INSTRUCTIONS)
  .digest('hex');

const USAGE = { inputTokens: 1, outputTokens: 1 };

// Everything handed over for one brief with the full team. Replies are stand-ins.
export async function handedOver(name) {
  const calls = [];
  const adapter = async ({ instructions, message }) => {
    calls.push({ kind: 'agent', instructions, message });
    return { text: '{"summary":"stand-in","points":[]}', usage: USAGE };
  };
  adapter.live = true; // so the made-up brief check applies here too
  adapter.search = async ({ query }) => {
    calls.push({ kind: 'search', instructions: SEARCH_INSTRUCTIONS, message: query });
    return { results: 'stand-in', usage: { ...USAGE, searches: 1 } };
  };
  await runResearch({ brief: loadBrief(name), agents: 'full', approve: async () => true, adapter });
  return calls;
}

export async function preflight() {
  const briefs = [];
  for (const file of Object.keys(APPROVED_QUERIES)) {
    const name = file.replace(/^brief-|\.json$/g, '');
    const calls = await handedOver(file);
    const findings = [...new Set(calls.flatMap((c) => scan(`${c.instructions}\n${c.message}`)))];
    briefs.push({ name, file, calls, findings });
  }
  return {
    fingerprint: instructionsFingerprint(),
    briefs,
    clean: briefs.every((b) => b.findings.length === 0),
  };
}
