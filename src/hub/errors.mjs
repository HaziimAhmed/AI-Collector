// Error classes for the AI Hub. Each one has a short `code` so a caller can tell
// them apart without reading the message. Messages are plain English and never
// contain a key (they pass through the engine's redact() first).

import { redact } from '../intel/safe.mjs';

export class HubError extends Error {
  constructor(message, code = 'HUB_ERROR') {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

// A live (paid) provider was asked for while live calls are locked.
export class LiveLocked extends HubError {
  constructor(provider, missing = []) {
    super(`Live calls to ${provider} are locked. Nothing was sent and no key was read. ${missing.join(' ')}`.trim(), 'LIVE_LOCKED');
    this.provider = provider;
  }
}

export class TransportDenied extends HubError {
  constructor(message = 'The network is closed: the default transport refuses every request.') { super(message, 'TRANSPORT_DENIED'); }
}

// kind: auth | rate-limit | server | bad-request | bad-response
export class ProviderError extends HubError {
  constructor(message, { kind = 'bad-response', status = null } = {}) {
    super(message, 'PROVIDER_ERROR');
    this.kind = kind;
    this.status = status;
    this.retryable = kind === 'rate-limit' || kind === 'server';
  }
}

export class NoRoute extends HubError { constructor(message, skipped = []) { super(message, 'NO_ROUTE'); this.skipped = skipped; } }
export class DelegationError extends HubError { constructor(message, problems = []) { super(message, 'DELEGATION'); this.problems = problems; } }
export class SkillError extends HubError { constructor(message) { super(message, 'SKILL'); } }
export class ToolRefused extends HubError { constructor(message) { super(message, 'TOOL_REFUSED'); } }

// A short, key-free text for any caught error.
export const safeMessage = (error) => redact(String(error?.message ?? error)).slice(0, 200);

// The five honest status words (nothing in this delivery can be LIVE).
export const STATUS_WORDS = Object.freeze(['LIVE', 'AUTHENTICATION REQUIRED', 'PARTIAL', 'MOCK', 'BLOCKED']);
