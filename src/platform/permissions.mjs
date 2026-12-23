// Publishing permissions. The answer is NO until the owner says YES for a project and a
// channel. Every change is written to the audit log.

import { guarded, notFound, refused, invalid } from './errors.mjs';
import { slug, id } from './validate.mjs';

function needProject(store, projectId) {
  const project = store.getProject(id(projectId, 'The project'));
  if (!project) throw notFound('The project');
  return project;
}

export function setAllowed(store, projectId, channel, allowed, actor = 'owner') {
  needProject(store, projectId);
  if (typeof allowed !== 'boolean') throw invalid('allowed must be true or false.');
  const clean = slug(channel, 'The channel');
  guarded(() => store.setPublishingPermission(projectId, clean, allowed, actor));
  return { projectId, channel: clean, allowed };
}

export function isAllowed(store, projectId, channel) {
  needProject(store, projectId);
  return store.getPublishingPermission(projectId, slug(channel, 'The channel'));
}

export const list = (store, projectId) => { needProject(store, projectId); return store.listPublishingPermissions(projectId); };

// Throws unless the project is active and the owner has allowed this channel.
export function assertCanPublish(store, projectId, channel) {
  const project = needProject(store, projectId);
  if (project.archived) throw refused('project_archived', 'The project is archived. Restore it first.');
  const clean = slug(channel, 'The channel');
  if (!store.getPublishingPermission(projectId, clean)) {
    throw refused('publish_not_allowed', `Publishing to "${clean}" is not allowed for this project. The owner has to allow it first.`);
  }
  return true;
}
