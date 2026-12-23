// The platform domain: projects, agents, tasks, permissions, connections, activity,
// campaigns, recovery and logging. Every module takes the store handle as its first argument.

export * as projects from './projects.mjs';
export * as agents from './agents.mjs';
export * as tasks from './tasks.mjs';
export * as permissions from './permissions.mjs';
export * as connections from './connections.mjs';
export * as activity from './activity.mjs';
export * as campaign from './campaign.mjs';
export * as recovery from './recovery.mjs';
export { createLogger } from './logger.mjs';
export { PlatformError, toSafeError } from './errors.mjs';
