// A plain-English activity feed for one project, read from the audit log. Only a short
// list of safe fields is used to build each sentence; the raw detail is never passed on.

import { redact } from '../intel/safe.mjs';
import { notFound } from './errors.mjs';
import { id } from './validate.mjs';

const q = (value) => (typeof value === 'string' && value ? `"${value}"` : 'an item');
const yesNo = (allowed) => (allowed ? 'allowed' : 'not allowed');

const SENTENCES = {
  'project.create': (d) => `Project ${q(d.name)} was created.`,
  'project.update': (d) => `Project details were changed${d.nameChanged ? ` (name is now ${q(d.name)})` : ''}.`,
  'project.archive': () => 'The project was archived.',
  'project.restore': () => 'The project was restored.',
  'item.save': (d) => `A saved ${d.kind ?? 'item'} ${q(d.title)} was added.`,
  'approval.approve': (d) => `The owner approved: ${d.action ?? 'an action'}.`,
  'approval.refuse': (d) => `The owner refused: ${d.action ?? 'an action'}.`,
  'approval.use': (d) => `An approval was used once for: ${d.action ?? 'an action'}.`,
  'agent.register': (d) => `Agent ${q(d.name)} was added (${d.role ?? 'no role'}).`,
  'agent.update': (d) => `Agent ${q(d.name)} was changed.`,
  'agent.status': (d) => `Agent ${q(d.name)} is now ${d.to ?? 'updated'}.`,
  'agent.retire': (d) => `Agent ${q(d.name)} was retired.`,
  'task.create': (d) => `Task ${q(d.title)} was created.`,
  'task.update': (d) => `Task ${q(d.title)} was changed.`,
  'task.assign': (d) => `Task ${q(d.title)} was given to ${d.to === 'agent' ? 'an agent' : d.to === 'person' ? 'a person' : 'nobody'}.`,
  'task.status': (d) => `Task ${q(d.title)} moved from ${d.from} to ${d.to}.`,
  'permission.set': (d) => `Publishing to ${q(d.channel)} is now ${yesNo(d.allowed)}.`,
  'connection.link': (d) => `The tool ${q(d.serviceId)} was linked to this project.`,
  'connection.unlink': (d) => `The tool ${q(d.serviceId)} was unlinked from this project.`,
  'campaign.create': (d) => `Campaign ${q(d.name)} was created.`,
  'campaign.configure': (d) => `Campaign ${q(d.name)} was set up (version ${d.version}).`,
  'campaign.review': (d) => `Campaign ${q(d.name)} was sent for review (version ${d.version}).`,
  'campaign.edit': (d) => `Campaign ${q(d.name)} was opened for editing (now version ${d.version}); older approvals no longer count.`,
  'campaign.launch': (d) => `Campaign ${q(d.name)} was launched in MOCK mode only. Nothing was published and no money was spent.`,
  'campaign.cancel': (d) => `Campaign ${q(d.name)} was cancelled.`,
  'campaign.mock-launch-recorded': () => 'A mock launch record was saved. No real ad was made.',
  'store.migrated': () => 'The local data file was upgraded to a newer layout. A safety copy was made first.',
};

export function describe(entry) {
  const make = SENTENCES[entry.action];
  const text = make ? make(entry.detail ?? {}) : `Something happened (${entry.action}).`;
  return redact(text);
}

// Newest first. `limit` is 1 to 200 (default 50).
export function listActivity(store, projectId, limit = 50) {
  if (!store.getProject(id(projectId, 'The project'))) throw notFound('The project');
  const n = Math.max(1, Math.min(200, Math.trunc(Number(limit)) || 50));
  return store.listAudit({ limit: n, projectId }).map((e) => ({ seq: e.seq, at: e.at, by: e.actor, action: e.action, text: describe(e) }));
}
