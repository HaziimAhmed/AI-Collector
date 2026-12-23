// Agents: the AI helpers a project (or the whole workspace) can use.

import { guarded, notFound, invalid, refused } from './errors.mjs';
import { plainText, oneOf, id, plainJson } from './validate.mjs';
import { AGENT_STATUSES } from '../store/store.mjs';

const text = (v, label) => plainText(v, label, { max: 120 });

export function register(store, { projectId = null, name, role, department, config = {} } = {}, actor = 'owner') {
  if (projectId !== null) { id(projectId, 'The project'); if (!store.getProject(projectId)) throw notFound('The project'); }
  const clean = { projectId, name: text(name, 'An agent name'), role: text(role, 'A role'), department: text(department, 'A department'), config: plainJson(config, 'The agent settings') };
  return guarded(() => store.insertAgent(clean, actor));
}

export function get(store, agentId) {
  const agent = store.getAgent(id(agentId, 'The agent'));
  if (!agent) throw notFound('The agent');
  return agent;
}

export function update(store, agentId, { name, role, department, config } = {}, actor = 'owner') {
  const agent = get(store, agentId);
  if (agent.status === 'retired') throw refused('agent_retired', 'A retired agent cannot be changed.');
  const patch = {};
  if (name !== undefined) patch.name = text(name, 'An agent name');
  if (role !== undefined) patch.role = text(role, 'A role');
  if (department !== undefined) patch.department = text(department, 'A department');
  if (config !== undefined) patch.config = plainJson(config, 'The agent settings');
  if (!Object.keys(patch).length) throw invalid('Nothing to change.');
  guarded(() => store.updateAgent(agentId, patch, actor));
  return get(store, agentId);
}

export function setStatus(store, agentId, status, actor = 'owner') {
  const agent = get(store, agentId);
  oneOf(status, AGENT_STATUSES, 'The status');
  if (status === 'retired') throw invalid('Use retire() to retire an agent.');
  if (agent.status === 'retired') throw refused('agent_retired', 'A retired agent cannot be brought back.');
  guarded(() => store.updateAgent(agentId, { status }, actor, 'agent.status', { from: agent.status, to: status }));
  return get(store, agentId);
}

// Retiring keeps the record. It is refused while open tasks are still assigned to the agent.
export function retire(store, agentId, actor = 'owner') {
  const agent = get(store, agentId);
  if (agent.status === 'retired') throw refused('agent_retired', 'The agent is already retired.');
  const open = store.listTasks({ agentId }).filter((t) => t.status !== 'done');
  if (open.length) throw refused('agent_has_open_tasks', `This agent still has ${open.length} open task(s). Give them to someone else first.`);
  guarded(() => store.updateAgent(agentId, { status: 'retired' }, actor, 'agent.retire', { from: agent.status }));
  return get(store, agentId);
}

export function list(store, { projectId = null, includeRetired = false } = {}) {
  return store.listAgents({ projectId, includeRetired });
}
