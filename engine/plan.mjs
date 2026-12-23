// Which agents run, in what order, and what each one is allowed to see.
// Follows docs/foundation/workflow.md.

export const STEPS = [
  { agent: 'intake-analyst', sees: [] },
  { agent: 'market-researcher', sees: ['intake-analyst'] },
  { agent: 'customer-researcher', sees: ['intake-analyst'] },
  { agent: 'audience-intent-analyst', sees: ['market-researcher', 'customer-researcher'] },
  { agent: 'strategist', sees: ['market-researcher', 'customer-researcher', 'audience-intent-analyst'] },
  { agent: 'meta-targeting-specialist', sees: ['audience-intent-analyst', 'strategist'] },
  { agent: 'challenger', sees: 'all' },
  { agent: 'copywriter', sees: ['audience-intent-analyst', 'strategist', 'meta-targeting-specialist'] },
  { agent: 'campaign-planner', sees: ['strategist', 'meta-targeting-specialist', 'copywriter'] },
  { agent: 'verifier', sees: 'all' },
  { agent: 'challenger', sees: 'all', final: true },
];

// Suggestions only. Nothing runs unless the owner names a choice.
export const PRESETS = {
  pilot: ['intake-analyst', 'market-researcher', 'challenger'],
  standard: ['intake-analyst', 'market-researcher', 'customer-researcher', 'audience-intent-analyst',
    'strategist', 'meta-targeting-specialist', 'challenger', 'verifier'],
  full: [...new Set(STEPS.map((step) => step.agent))],
};

export function makePlan(choice) {
  const names = PRESETS[choice] ?? String(choice ?? '').split(',').map((n) => n.trim()).filter(Boolean);
  const known = new Set(PRESETS.full);
  const unknown = names.filter((name) => !known.has(name));
  if (!names.length) throw new Error('Choose the agents: pilot, standard, full, or a list of names.');
  if (unknown.length) throw new Error(`Unknown agent: ${unknown.join(', ')}`);

  const steps = STEPS.filter((step) => names.includes(step.agent));
  // The final check is useful only after there is something new to check.
  const first = steps.findIndex((step) => step.agent === 'challenger' && !step.final);
  return steps.filter((step, index) => !step.final || index > first + 1);
}
