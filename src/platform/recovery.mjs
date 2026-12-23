// A read-only health check of the platform data. It reports problems and suggests fixes;
// it never changes or deletes anything. The owner decides what to do.

import { reviewHashOf } from './campaign.mjs';

const issue = (code, severity, type, id, message, suggestion) => ({ code, severity, subject: { type, id }, message, suggestion });

export function checkConsistency(store) {
  const issues = [];
  const projects = new Map(store.listProjects().map((p) => [p.id, p]));
  const tasks = store.listTasks();
  const campaigns = store.listCampaigns();
  const agents = new Map(store.listAgents({ includeRetired: true }).map((a) => [a.id, a]));

  for (const task of tasks) {
    if (!projects.has(task.projectId)) {
      issues.push(issue('task_orphan_project', 'error', 'task', task.id, `Task "${task.title}" points to a project that does not exist.`, 'Export the task if needed, then ask support to remove it. Nothing was changed.'));
    }
    if (task.agentId) {
      const agent = agents.get(task.agentId);
      if (!agent) issues.push(issue('task_orphan_agent', 'error', 'task', task.id, `Task "${task.title}" is given to an agent that does not exist.`, 'Give the task to another agent or a person.'));
      else {
        if (agent.projectId !== null && agent.projectId !== task.projectId) issues.push(issue('task_agent_other_project', 'error', 'task', task.id, `Task "${task.title}" is given to an agent from another project.`, 'Give the task to an agent of this project.'));
        if (agent.status === 'retired' && task.status !== 'done') issues.push(issue('task_retired_agent', 'warning', 'task', task.id, `Task "${task.title}" is open but its agent is retired.`, 'Give the task to another agent or a person.'));
      }
    }
  }

  for (const c of campaigns) {
    const label = `Campaign "${c.name}"`;
    if (!projects.has(c.projectId)) issues.push(issue('campaign_orphan_project', 'error', 'campaign', c.id, `${label} points to a project that does not exist.`, 'Keep the data and ask support to repair the link.'));
    const hasConfig = Object.keys(c.config).length > 0;
    const mock = store.getMockLaunch(c.id);
    if (c.stage === 'launch') issues.push(issue('campaign_impossible_stage', 'error', 'campaign', c.id, `${label} is stuck in the "launch" step, which should never be saved.`, 'Cancel the campaign and create it again.'));
    if (c.stage === 'create' && hasConfig) issues.push(issue('campaign_impossible_stage', 'warning', 'campaign', c.id, `${label} has settings but is still in the create step.`, 'Open it and set it up again.'));
    if (['configure', 'review', 'edit', 'launched-mock'].includes(c.stage) && !hasConfig) issues.push(issue('campaign_impossible_stage', 'error', 'campaign', c.id, `${label} is in "${c.stage}" but has no settings.`, 'Cancel the campaign and create it again.'));
    if (c.stage === 'edit' && c.version < 2) issues.push(issue('campaign_impossible_stage', 'warning', 'campaign', c.id, `${label} is in the edit step but its version was never raised.`, 'Review and send it for review again.'));
    if (['create', 'configure', 'edit'].includes(c.stage) && c.reviewHash) issues.push(issue('campaign_stale_hash', 'warning', 'campaign', c.id, `${label} still holds an old review code while in "${c.stage}".`, 'Send it for review again to make a new code.'));
    if (c.stage === 'review' && !c.reviewHash) issues.push(issue('campaign_missing_hash', 'error', 'campaign', c.id, `${label} is in review but has no review code.`, 'Open it for editing and send it for review again.'));
    if ((c.stage === 'review' || c.stage === 'launched-mock') && c.reviewHash && hasConfig && c.reviewHash !== reviewHashOf(c)) {
      issues.push(issue('campaign_hash_mismatch', 'error', 'campaign', c.id, `${label} changed after its review code was made.`, c.stage === 'review' ? 'Open it for editing and send it for review again.' : 'Check the audit log for who changed it.'));
    }
    if (c.stage === 'launched-mock' && !mock) issues.push(issue('campaign_missing_launch_record', 'error', 'campaign', c.id, `${label} says it was launched (mock) but has no mock launch record.`, 'Check the audit log before doing anything else.'));
    if (mock && c.stage !== 'launched-mock') issues.push(issue('campaign_unexpected_launch_record', 'error', 'campaign', c.id, `${label} has a mock launch record but is in "${c.stage}".`, 'Check the audit log before doing anything else.'));
  }

  const chain = store.verifyAudit();
  if (!chain.ok) issues.push(issue('audit_chain_broken', 'error', 'audit', String(chain.brokenAt), `The audit log is broken at record ${chain.brokenAt}.`, 'Restore the latest backup.'));
  if (!store.integrity()) issues.push(issue('database_integrity', 'error', 'database', 'main', 'The database failed its own integrity check.', 'Restore the latest backup.'));

  return {
    ok: !issues.some((i) => i.severity === 'error'),
    checkedAt: store.now(),
    counts: { projects: projects.size, tasks: tasks.length, campaigns: campaigns.length, agents: agents.size },
    issues,
    readOnly: true,
  };
}
