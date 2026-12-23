// The ONE engine rule the app keeps a copy of: the research form pre-check, so the
// form can answer before anything is sent (src/intel/research.mjs, input part).
// engine-samples.test.ts compares it with the engine on many inputs; when the
// bridge is connected the engine itself is the authority (POST /validate/research-input).
// Ad advice, plans, lead quality, recommendations and reports are never computed
// by the app: it shows the engine's own results (engine samples or the bridge).

import type { ResearchInput } from '../types';

const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONE = /\+?\d[\d\s().-]{7,}\d/;

/** Same rules as validateResearchInput(): returns a list of problems (empty when valid). */
export function validateResearchInput(input: ResearchInput): string[] {
  const problems: string[] = [];
  const req = (key: 'product' | 'objective' | 'market', max: number) => {
    const v = input[key];
    if (typeof v !== 'string' || !v.trim()) problems.push(`${key}: must not be empty`);
    else if (v.length > max) problems.push(`${key}: must be at most ${max} letters`);
  };
  req('product', 500);
  req('objective', 500);
  req('market', 500);
  if (input.context !== undefined && input.context.length > 2000) problems.push('context: must be at most 2000 letters');
  if (!Array.isArray(input.geography) || input.geography.length < 1) problems.push('geography: needs at least 1 item(s)');
  else if (input.geography.length > 20) problems.push('geography: has more than 20 items');
  else input.geography.forEach((g, i) => { if (!g.trim()) problems.push(`geography[${i}]: must not be empty`); });
  const all = [input.product, input.objective, input.market, input.context ?? '', ...(input.geography ?? [])];
  for (const value of all) {
    if (EMAIL.test(value) || PHONE.test(value)) {
      problems.push('input: contains an e-mail address or phone-like number; research uses no personal data');
      break;
    }
  }
  return problems;
}
