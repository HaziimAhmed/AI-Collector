// Tasks: simple work items. A task belongs to one project and is given either to an agent
// or to a person, never both. Status can only move along the allowed steps below.

import { guarded, notFound, invalid, refused } from './errors.mjs';
import { plainText, oneOf, id, day } from './validate.mjs';
import { TASK_STATUSES, TASK_PRIORITIES } from '../store/store.mjs';

export const ALLOWED_MOVES = Object.freeze({
  todo: ['in_progress', 'blocked'],
  in_progress: ['todo', 'blocked', 'review'],
  blocked: ['todo', 'in_progress'],
  review: ['in_progress', 'done'],
  done: ['in_progress'], // reopen
});

export function get(store, taskId) {
  const task = store.getTask(id(taskId, 'The task'));
  if (!task) throw notFound('The task');
  return task;
}

function checkAgent(store, projectId, agentId) {
  const agent = store.getAgent(id(agentId, 'The agent'));
  if (!agent) throw notFound('The agent');
  if (agent.projectId !== null && agent.projectId !== projectId) throw refused('agent_other_project', 'That agent belongs to another project.');
  if (agent.status === 'retired') throw refused('agent_retired', 'That agent is retired.');
}

export function create(store, { projectId, title, description = '', agentId = null, assignee = null, priority = 'normal', dueDate = null } = {}, actor = 'owner') {
  if (!store.getProject(id(projectId, 'The project'))) throw notFound('The project');
  if (agentId !== null && assignee !== null) throw invalid('Give the task to an agent or to a person, not both.');
  const clean = {
    projectId,
    title: plainText(title, 'A task title', { max: 200 }),
    description: plainText(description, 'A description', { min: 0, max: 2000 }),
    agentId: null, assignee: null,
    priority: oneOf(priority, TASK_PRIORITIES, 'The priority'),
    dueDate: dueDate === null ? null : day(dueDate, 'The due date'),
  };
  if (agentId !== null) { checkAgent(store, projectId, agentId); clean.agentId = agentId; }
  if (assignee !== null) clean.assignee = plainText(assignee, 'A person name', { max: 120 });
  return guarded(() => store.insertTask(clean, actor));
}

// Give the task to an agent OR a person. Pass { agentId: null, assignee: null } to unassign.
export function assign(store, taskId, { agentId = null, assignee = null } = {}, actor = 'owner') {
  const task = get(store, taskId);
  if (agentId !== null && assignee !== null) throw invalid('Give the task to an agent or to a person, not both.');
  const patch = { agentId: null, assignee: null };
  if (agentId !== null) { checkAgent(store, task.projectId, agentId); patch.agentId = agentId; }
  if (assignee !== null) patch.assignee = plainText(assignee, 'A person name', { max: 120 });
  guarded(() => store.updateTask(taskId, patch, actor, 'task.assign', { to: agentId ? 'agent' : assignee ? 'person' : 'nobody' }));
  return get(store, taskId);
}

export function setStatus(store, taskId, status, actor = 'owner') {
  const task = get(store, taskId);
  oneOf(status, TASK_STATUSES, 'The status');
  if (!ALLOWED_MOVES[task.status].includes(status)) {
    throw refused('illegal_task_move', `A task cannot go from "${task.status}" to "${status}". Allowed: ${ALLOWED_MOVES[task.status].join(', ')}.`);
  }
  guarded(() => store.updateTask(taskId, { status }, actor, 'task.status', { from: task.status, to: status }));
  return get(store, taskId);
}

export function list(store, projectId, { status, agentId, assignee, priority } = {}) {
  if (!store.getProject(id(projectId, 'The project'))) throw notFound('The project');
  if (status !== undefined) oneOf(status, TASK_STATUSES, 'The status');
  if (priority !== undefined) oneOf(priority, TASK_PRIORITIES, 'The priority');
  return store.listTasks({ projectId, status, agentId, assignee, priority });
}

// How many tasks are in each status, for the dashboard.
export function summary(store, projectId) {
  if (!store.getProject(id(projectId, 'The project'))) throw notFound('The project');
  const byStatus = store.taskCounts(projectId);
  return { total: Object.values(byStatus).reduce((a, b) => a + b, 0), byStatus };
}
