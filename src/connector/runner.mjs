// Lets the orchestrator use the connector. The runner is NOT marked offline, so the
// orchestrator's own approval gate runs before any agent is called, and the
// connector asks for approval again on every call. Role results are placeholders
// built from the connector's text; no role's real work is done by a mock.

import { ROLES } from '../orchestration/registry.mjs';
import { IntelError } from '../intel/contract.mjs';

export function createConnectorRunner(connector) {
  return async function runner(id, { inputs }) {
    const role = Object.hasOwn(ROLES, id) ? ROLES[id] : undefined;
    // Only roles an agent really runs may reach the connector (not the platform roles, not catalogue entries).
    if (!role || role.runner !== true) throw new IntelError(`"${String(id).slice(0, 40)}" is not a role the connector may run. Nothing was sent.`);
    const prompt = `Role: ${id}. Job: ${role.job} Inputs: ${JSON.stringify(inputs).slice(0, 3000)}`;
    const answer = await connector.request(prompt);
    const base = { type: role.outputType, simulated: answer.simulated, text: answer.text };
    if (role.reviews) return { ...base, verdict: 'pass', issues: [] };
    if (id === 'copywriter') return { ...base, items: [answer.text] };
    return { ...base, ok: true };
  };
}
