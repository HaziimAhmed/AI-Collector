// Projects: create exists in the store; this adds a checked update of name and description.

import { guarded, notFound, invalid } from './errors.mjs';
import { plainText, id } from './validate.mjs';

export function create(store, name, actor = 'owner') {
  const clean = plainText(name, 'A project name', { max: 120 });
  return guarded(() => store.createProject(clean, actor));
}

export function get(store, projectId) {
  const project = store.getProject(id(projectId, 'The project'));
  if (!project) throw notFound('The project');
  return project;
}

export function update(store, projectId, { name, description } = {}, actor = 'owner') {
  get(store, projectId);
  if (name === undefined && description === undefined) throw invalid('Give a new name or a new description.');
  const patch = {};
  if (name !== undefined) patch.name = plainText(name, 'A project name', { max: 120 });
  if (description !== undefined) patch.description = plainText(description, 'A description', { min: 0, max: 2000 });
  guarded(() => store.updateProject(projectId, patch, actor));
  return get(store, projectId);
}

export const list = (store) => store.listProjects();
