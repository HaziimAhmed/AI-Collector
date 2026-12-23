// The one honest status of a connector. Exactly one of five words:
//   LIVE                     signed in, and a health check through a REAL connection worked in the last 24 hours
//   AUTHENTICATION REQUIRED  no usable sign-in (or key) yet
//   PARTIAL                  signed in, but something is blocked, unchecked, stale or failing
//   MOCK                     fake data or a fake local server; no real service involved
//   BLOCKED                  the whole service is held back by a rule, a missing plan or a missing approval
// LIVE is impossible unless lastHealth.transportKind === 'real'.

export const STATUSES = Object.freeze(['LIVE', 'AUTHENTICATION REQUIRED', 'PARTIAL', 'MOCK', 'BLOCKED']);
export const HEALTH_MAX_AGE_MS = 24 * 3_600_000;

// Can this capability be used right now? Returns { available, kind, reason }.
//   kind: 'ok' | 'blocked' | 'plan' | 'scope'
export function capabilityAvailability(definition, capability, { grantedScopes = [], confirmations = {} } = {}) {
  const blockedByRule = (definition.blockedCapabilities ?? []).find((b) => (typeof b === 'string' ? b : b.id) === capability.id);
  if (blockedByRule) return { available: false, kind: 'blocked', reason: (typeof blockedByRule === 'object' && blockedByRule.reason) || 'Blocked by the owner rule.' };
  if (capability.blocked && !confirmations[capability.confirmKey]) return { available: false, kind: 'blocked', reason: capability.blockedReason ?? 'Blocked until the owner confirms.' };
  if (capability.planRequired && !confirmations[capability.confirmKey]) return { available: false, kind: 'plan', reason: `Needs the ${capability.planRequired} plan, which the owner has not confirmed.` };
  const missing = (capability.needsScopes ?? []).filter((s) => !grantedScopes.includes(s));
  if (missing.length > 0) return { available: false, kind: 'scope', reason: `Permission not granted: ${missing.join(', ')}.` };
  return { available: true, kind: 'ok', reason: '' };
}

export function serviceBlockOf(definition, confirmations = {}) {
  const block = definition.serviceBlock;
  if (block && !confirmations[block.confirmKey]) return block;
  return null;
}

// credentialState comes from the credential service; lastHealth from the manager.
export function computeStatus({ definition, credentialState = {}, adapterKind = 'real', lastHealth = null, now = Date.now(), confirmations = {} } = {}) {
  if (!definition) throw new TypeError('A definition is needed.');
  const done = (status, reason, nextStep, extra = {}) => ({ status, reason, nextStep, warnings: [], ...extra });

  const block = serviceBlockOf(definition, confirmations);
  if (block) return done('BLOCKED', block.reason, block.nextStep);

  if (adapterKind === 'mock') {
    return done('MOCK', 'Fake sample data is shown. No real service is connected.', 'Nothing to do for the demo. To use real data, follow the setup steps and connect for real.');
  }

  if (!credentialState.connected) {
    const reason = credentialState.reconnectNeeded
      ? `Sign-in needed again: ${credentialState.reconnectReason ?? 'the saved sign-in no longer works'}.`
      : credentialState.refreshExpired
        ? 'The saved sign-in has run out.'
        : 'No sign-in or key is saved yet.';
    const next = credentialState.reconnectNeeded || credentialState.refreshExpired
      ? 'Open Connections, choose this service and press Reconnect.'
      : 'Open Connections, choose this service and follow the setup steps.';
    return done('AUTHENTICATION REQUIRED', reason, next);
  }

  const warnings = [];
  if (credentialState.refreshWarning) warnings.push('The sign-in runs out within 1 day. Reconnect soon.');

  if (lastHealth && (lastHealth.transportKind === 'mock' || lastHealth.transportKind === 'loopback')) {
    return done('MOCK', `The last check ran against a ${lastHealth.transportKind === 'mock' ? 'mock' : 'fake local'} server, not the real service.`, 'Run the health check again with the real connection switched on.', { warnings });
  }
  if (lastHealth && lastHealth.transportKind !== 'real') {
    // Anything that is not the real connection can never count (fail closed).
    return done('PARTIAL', 'The last check did not go through the real connection, so it does not count.', 'Switch the network on for this service and run the health check.', { warnings });
  }
  if (!lastHealth || lastHealth.checked === false) {
    return done('PARTIAL', lastHealth ? 'Credentials are saved but no real check was possible (the network is switched off).' : 'Credentials are saved but the connection was never checked.', 'Switch the network on for this service and run the health check.', { warnings });
  }
  if (lastHealth.ok !== true) {
    return done('PARTIAL', 'The last health check failed.', 'Open the connection details, read the error, then run the check again or reconnect.', { warnings });
  }
  if (now - lastHealth.at > HEALTH_MAX_AGE_MS) {
    return done('PARTIAL', 'The last successful health check is older than 24 hours.', 'Run the health check again.', { warnings });
  }

  const granted = credentialState.grantedScopes ?? [];
  const limited = [];
  const missingMain = [];
  for (const cap of definition.capabilities) {
    const a = capabilityAvailability(definition, cap, { grantedScopes: granted, confirmations });
    if (a.available) continue;
    if (a.kind === 'blocked' || a.kind === 'plan') limited.push(`${cap.id}: ${a.reason}`);
    if (cap.main) missingMain.push(`${cap.id}: ${a.reason}`);
  }
  for (const b of definition.blockedCapabilities ?? []) limited.push(`${typeof b === 'string' ? b : b.id}: ${typeof b === 'object' ? b.reason : 'Blocked.'}`);

  if (missingMain.length > 0 || limited.length > 0) {
    const first = (missingMain[0] ?? limited[0]);
    return done('PARTIAL', `Connected and checked, but some actions are not available (${first})`, 'See the capability list for what is blocked or needs a plan or permission.', { warnings, limited: [...missingMain, ...limited] });
  }
  return done('LIVE', 'Connected, and a health check through the real connection worked in the last 24 hours.', 'Nothing to do.', { warnings });
}
