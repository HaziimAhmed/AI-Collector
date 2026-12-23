// Which connected tools a project uses. This stores a link only (a service id), never a key.

import { guarded, notFound } from './errors.mjs';
import { slug, id } from './validate.mjs';

function needProject(store, projectId) {
  if (!store.getProject(id(projectId, 'The project'))) throw notFound('The project');
}

export function link(store, projectId, serviceId, actor = 'owner') {
  needProject(store, projectId);
  const clean = slug(serviceId, 'The service id', 64);
  guarded(() => store.setProjectConnection(projectId, clean, true, actor));
  return { projectId, serviceId: clean, linked: true };
}

export function unlink(store, projectId, serviceId, actor = 'owner') {
  needProject(store, projectId);
  const clean = slug(serviceId, 'The service id', 64);
  guarded(() => store.setProjectConnection(projectId, clean, false, actor));
  return { projectId, serviceId: clean, linked: false };
}

export function list(store, projectId, options = {}) {
  needProject(store, projectId);
  return store.listProjectConnections(projectId, options);
}
