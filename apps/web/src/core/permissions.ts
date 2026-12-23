// ONE central permission system for people and agents.
//
// Levels, from least to most powerful:
//   read, edit, execute-sandbox, connect-external, access-external-data, publish-deploy
//
// In this build the last three can never be granted: they need a real backend
// with server-side credential storage, which does not exist yet. Asking for
// them creates an approval request that records a decision and runs nothing.
//
// There is deliberately NO level for payments, trading, transfers or ad spend.

export const LEVELS = ['read', 'edit', 'execute-sandbox', 'connect-external', 'access-external-data', 'publish-deploy'] as const;
export type Level = (typeof LEVELS)[number];

/** Levels that need a backend and explicit approval. Never granted in this build. */
export const BACKEND_LEVELS: readonly Level[] = ['connect-external', 'access-external-data', 'publish-deploy'];

/** Things that always need a separate, explicit approval from the owner. */
export const APPROVAL_KINDS = [
  'account-connection', 'external-data-transfer', 'paid-usage', 'publishing', 'deployment',
  'destructive-change', 'sensitive-data', 'skill-installation', 'permission-change',
] as const;
export type ApprovalKind = (typeof APPROVAL_KINDS)[number];

/** Capabilities no agent and no person can get inside this app, ever. */
export const FORBIDDEN_CAPABILITIES = [
  'payments', 'trading', 'money-transfer', 'brokerage-access', 'ad-spend', 'credential-collection', 'attack-real-systems',
] as const;
export type ForbiddenCapability = (typeof FORBIDDEN_CAPABILITIES)[number];

export type UserRole = 'owner' | 'editor' | 'viewer';

export const ROLE_LEVELS: Record<UserRole, Level[]> = {
  owner: ['read', 'edit', 'execute-sandbox'],
  editor: ['read', 'edit', 'execute-sandbox'],
  viewer: ['read'],
};

/** Actions in the app and the level each needs. Owner-only actions are marked. */
export const ACTIONS = {
  'project.create': { level: 'edit', ownerOnly: false },
  'project.delete': { level: 'edit', ownerOnly: true },
  'knowledge.add': { level: 'edit', ownerOnly: false },
  'task.create': { level: 'edit', ownerOnly: false },
  'copy.save': { level: 'edit', ownerOnly: false },
  'workflow.save': { level: 'edit', ownerOnly: false },
  'workflow.run': { level: 'execute-sandbox', ownerOnly: false },
  'sandbox.run': { level: 'execute-sandbox', ownerOnly: false },
  'lab.scope': { level: 'edit', ownerOnly: true },
  'chat.send': { level: 'edit', ownerOnly: false },
  'approval.request': { level: 'read', ownerOnly: false },
  'approval.decide': { level: 'edit', ownerOnly: true },
  'skill.toggle': { level: 'edit', ownerOnly: true },
  'campaign.edit': { level: 'edit', ownerOnly: false },
  'campaign.request-launch': { level: 'edit', ownerOnly: false },
  'campaign.delete': { level: 'edit', ownerOnly: true },
  // Real launch needs a connected ad platform and a backend: never granted in this build.
  'campaign.launch': { level: 'publish-deploy', ownerOnly: true },
  'integration.connect': { level: 'connect-external', ownerOnly: true },
  'data.export-external': { level: 'access-external-data', ownerOnly: true },
  'publish': { level: 'publish-deploy', ownerOnly: true },
} as const satisfies Record<string, { level: Level; ownerOnly: boolean }>;
export type Action = keyof typeof ACTIONS;

export interface Verdict { allowed: boolean; reason: 'ok' | 'role-lacks-level' | 'owner-only' | 'needs-backend' | 'self-grant' | 'forbidden' | 'not-signed-in' }

export function can(role: UserRole | null, action: Action): Verdict {
  if (!role) return { allowed: false, reason: 'not-signed-in' };
  const rule = ACTIONS[action];
  if (BACKEND_LEVELS.includes(rule.level)) return { allowed: false, reason: 'needs-backend' };
  if (rule.ownerOnly && role !== 'owner') return { allowed: false, reason: 'owner-only' };
  if (!ROLE_LEVELS[role].includes(rule.level)) return { allowed: false, reason: 'role-lacks-level' };
  return { allowed: true, reason: 'ok' };
}

export type Requester = { kind: 'agent'; id: string } | { kind: 'user'; id: string; role: UserRole };

export interface PermissionRequestOutcome {
  granted: false;
  /** 'refused' ends here. 'approval-requested' creates a pending owner approval and still grants nothing now. */
  result: 'refused' | 'approval-requested';
  reason: string;
}

/**
 * Someone asks to widen an agent's permissions. Nothing is granted directly:
 * an agent asking for itself (or any agent asking) is refused, finance and
 * trading agents can never go beyond read and sandbox, and everything else
 * becomes an approval request for the owner.
 */
export function requestAgentPermission(agent: { id: string; department: string; permissions: Level[] }, level: Level, by: Requester): PermissionRequestOutcome {
  if (by.kind === 'agent') {
    return { granted: false, result: 'refused', reason: by.id === agent.id ? 'Agents cannot grant themselves new permissions.' : 'Agents cannot grant permissions to other agents.' };
  }
  if (by.role !== 'owner') return { granted: false, result: 'refused', reason: 'Only the owner can ask to change agent permissions.' };
  if (agent.permissions.includes(level)) return { granted: false, result: 'refused', reason: 'The agent already has this level.' };
  if (agent.department === 'finance' && !['read', 'execute-sandbox'].includes(level)) {
    return { granted: false, result: 'refused', reason: 'Finance agents are limited to analysis.' };
  }
  return { granted: false, result: 'approval-requested', reason: BACKEND_LEVELS.includes(level) ? 'Recorded for owner approval. This level also needs a backend that does not exist yet.' : 'Recorded for owner approval.' };
}
