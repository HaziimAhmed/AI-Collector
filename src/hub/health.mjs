// Provider health: unknown -> healthy -> degraded -> down.
//   success                      -> healthy (failures reset)
//   first failure                -> degraded
//   `failureThreshold` failures in a row -> down for `coolDownMs`
//   after the cool-down a down provider may be tried again (it counts as degraded)
// The clock is injected. check() touches the transport ONLY when live calls are
// allowed; otherwise it answers MOCK or BLOCKED with no network at all.

import { liveCallsAllowed, liveCallsWhyNot, buildRequest, sendAndParse } from './providers.mjs';
import { HubError, safeMessage } from './errors.mjs';

export const HEALTH_STATES = Object.freeze(['unknown', 'healthy', 'degraded', 'down']);

export function createHealth({ now = () => new Date(), failureThreshold = 3, coolDownMs = 60_000, gate, transport, keys, kinds = {} } = {}) {
  if (!Number.isInteger(failureThreshold) || failureThreshold < 1) throw new HubError('failureThreshold must be a whole number of at least 1.', 'BAD_CONFIG');
  if (!Number.isFinite(coolDownMs) || coolDownMs < 0) throw new HubError('coolDownMs must be 0 or more.', 'BAD_CONFIG');
  const book = new Map();
  const at = () => now().getTime();
  const entry = (id) => {
    if (!book.has(id)) book.set(id, { state: 'unknown', failures: 0, since: at(), downUntil: 0, lastError: null });
    return book.get(id);
  };
  const move = (e, state) => { if (e.state !== state) { e.state = state; e.since = at(); } };

  return {
    state(id) {
      const e = entry(id);
      return { id, state: e.state, consecutiveFailures: e.failures, since: new Date(e.since).toISOString(), coolDownEndsAt: e.state === 'down' ? new Date(e.downUntil).toISOString() : null, lastError: e.lastError };
    },
    recordSuccess(id) { const e = entry(id); e.failures = 0; e.lastError = null; move(e, 'healthy'); },
    recordFailure(id, error) {
      const e = entry(id);
      e.failures += 1;
      e.lastError = error === undefined ? null : safeMessage(error);
      if (e.failures >= failureThreshold) { move(e, 'down'); e.downUntil = at() + coolDownMs; } else move(e, 'degraded');
    },
    // May this provider be used right now? A down provider is skipped until its cool-down ends.
    usable(id) {
      const e = entry(id);
      if (e.state !== 'down') return true;
      if (at() >= e.downUntil) { move(e, 'degraded'); return true; }
      return false;
    },
    // An honest answer without touching the network unless live calls are allowed.
    async check(id) {
      const checkedAt = now().toISOString();
      if (kinds[id] === 'mock') return { id, status: 'MOCK', reason: 'The mock provider is built in. It makes no network call, so there is nothing to check.', networkTouched: false, checkedAt };
      const ctx = gate(id);
      if (!liveCallsAllowed(ctx)) return { id, status: 'BLOCKED', reason: liveCallsWhyNot(ctx).join(' '), networkTouched: false, checkedAt };
      try {
        const key = await keys.get(id);
        const request = buildRequest(id, { tier: 'small', prompt: 'ping', maxTokens: 1 }, key);
        await sendAndParse(id, transport, request);
        this.recordSuccess(id);
        // A non-mock transport reaching the real service is the only road to LIVE.
        return { id, status: transport.kind === 'http' ? 'LIVE' : 'PARTIAL', reason: transport.kind === 'http' ? 'The service answered.' : 'Answered by a stand-in transport, not the real service.', networkTouched: true, checkedAt };
      } catch (error) {
        this.recordFailure(id, error);
        return { id, status: 'BLOCKED', reason: `The check failed: ${safeMessage(error)}`, networkTouched: true, checkedAt };
      }
    },
  };
}
