// The connector manager: the one door the app uses for every outside service.
// It checks, in order: is the capability known, is it blocked by a rule, does the
// service need a plan or approval, are the permissions (scopes) granted, did the
// owner approve a risky action, is the network allowed. Only then does it call out.
// The default transport refuses everything, so by default NOTHING leaves this computer.

import { ConnectorError } from './errors.mjs';
import { createHttpClient, deniedTransport } from './http.mjs';
import { createCredentialService } from './oauth.mjs';
import { CATALOG, REDIRECT_URI_DEFAULT, assertDefinition } from './catalog.mjs';
import { capabilityAvailability, computeStatus, serviceBlockOf } from './status.mjs';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'PUT', 'DELETE', 'OPTIONS']);

export function createConnectorManager({
  vault,
  transport = deniedTransport,
  definitions = CATALOG,
  adapters = {},
  now = Date.now,
  audit = () => {},
  redirectUri = REDIRECT_URI_DEFAULT,
  httpOptions = {},
} = {}) {
  if (!vault) throw new TypeError('A vault is needed.');
  const allowLoopback = transport.allowLoopbackForTests === true;
  const map = new Map();
  for (const def of Array.isArray(definitions) ? definitions : Object.values(definitions)) {
    assertDefinition(def, { allowLoopback });
    map.set(def.id, def);
  }
  const http = createHttpClient({ transport, now, ...httpOptions });
  const creds = createCredentialService({ vault, transport, http, definitions: map, now });
  const lastHealth = new Map();

  // The audit callback only ever gets plain, non-secret details.
  function note(action, detail = {}) {
    try { audit(action, Object.freeze(structuredClone(detail))); } catch { /* an audit problem must not break a call */ }
  }

  const def = (id) => {
    const found = map.get(id);
    if (!found) throw new ConnectorError('INVALID_REQUEST', `Unknown connector: ${String(id).slice(0, 30)}.`);
    return found;
  };

  function confirmations(id) {
    const secret = vault.get(id, 'confirmations');
    if (!secret) return {};
    try { return JSON.parse(secret.reveal()); } catch { return {}; }
  }
  function setConfirmation(id, key, value) {
    const d = def(id);
    const known = new Set([d.serviceBlock?.confirmKey, ...d.capabilities.map((c) => c.confirmKey)].filter(Boolean));
    if (!known.has(key)) throw new ConnectorError('INVALID_REQUEST', `${d.name} has no confirmation called ${String(key).slice(0, 40)}.`);
    const next = { ...confirmations(id), [key]: value === true };
    vault.set(id, 'confirmations', JSON.stringify(next), { keys: Object.keys(next) });
    note('set-confirmation', { connectorId: id, key, value: value === true });
    return next;
  }

  const adapterKind = (id) => (adapters[id] || transport.kind === 'mock' ? 'mock' : 'real');

  function status(id) {
    const d = def(id);
    return computeStatus({ definition: d, credentialState: creds.credentialState(id), adapterKind: adapterKind(id), lastHealth: lastHealth.get(id) ?? null, now: now(), confirmations: confirmations(id) });
  }

  function throwIfServiceBlocked(d) {
    const block = serviceBlockOf(d, confirmations(d.id));
    if (block) throw new ConnectorError(block.kind === 'plan' ? 'PLAN_REQUIRED' : 'BLOCKED', block.reason);
  }

  // ---- sign-in -------------------------------------------------------------------
  function beginAuthorization(id, { scopes, acknowledgeWriteScopes = false, redirectUri: redirect = redirectUri } = {}) {
    const d = def(id);
    if (d.authKind !== 'oauth') throw new ConnectorError('INVALID_REQUEST', `${d.name} does not use a sign-in page.`);
    throwIfServiceBlocked(d);
    const wanted = scopes === undefined ? d.scopes.filter((s) => s.default).map((s) => s.id) : scopes;
    if (!Array.isArray(wanted) || wanted.length === 0) throw new ConnectorError('INVALID_REQUEST', 'Choose at least one permission.');
    const writes = [];
    for (const s of wanted) {
      const known = d.scopes.find((x) => x.id === s);
      if (!known) throw new ConnectorError('INVALID_REQUEST', `${d.name} has no permission called ${String(s).slice(0, 60)}.`);
      if (known.risk === 'write') writes.push(s);
    }
    if (writes.length > 0 && acknowledgeWriteScopes !== true) {
      throw new ConnectorError('FORBIDDEN_SCOPE', `These permissions can change things and need acknowledgeWriteScopes: ${writes.join(', ')}.`);
    }
    const result = creds.buildAuthorizationUrl(id, { scopes: [...new Set(wanted)], redirectUri: redirect });
    note('begin-authorization', { connectorId: id, scopes: wanted, writeScopes: writes });
    return result;
  }

  async function completeAuthorization({ id, state, code } = {}) {
    try {
      const result = await creds.completeAuthorization({ state, code, connectorId: id });
      lastHealth.delete(result.connectorId);
      note('complete-authorization', { connectorId: result.connectorId, scopes: result.scopes, ok: true });
      return result;
    } catch (error) {
      note('complete-authorization', { connectorId: id ?? null, ok: false, code: error.code });
      throw error;
    }
  }

  // ---- calling out -----------------------------------------------------------------
  function buildUrl(d, cap, request) {
    const params = request.params ?? {};
    const path = cap.path.replace(/\{(\w+)\}/g, (_, name) => {
      const v = params[name];
      if (typeof v !== 'string' && typeof v !== 'number') throw new ConnectorError('INVALID_REQUEST', `The request needs the value "${name}".`);
      return encodeURIComponent(String(v));
    });
    const url = new URL(`${(cap.base ?? d.apiBase).replace(/\/$/, '')}${path}`);
    for (const [k, v] of Object.entries(request.query ?? {})) {
      if (['string', 'number', 'boolean'].includes(typeof v)) url.searchParams.set(k, String(v));
      else throw new ConnectorError('INVALID_REQUEST', `Query value "${k}" must be text, a number or true/false.`);
    }
    return url.toString();
  }

  async function execute(id, capabilityId, request = {}) {
    const d = def(id);
    if (request === null || typeof request !== 'object') throw new ConnectorError('INVALID_REQUEST', 'The request must be an object.');
    const refuse = (error) => { note('call-refused', { connectorId: id, capability: capabilityId, code: error.code }); throw error; };

    const rule = (d.blockedCapabilities ?? []).find((b) => (typeof b === 'string' ? b : b.id) === capabilityId);
    if (rule) refuse(new ConnectorError('BLOCKED', `${capabilityId} is blocked: ${typeof rule === 'object' ? rule.reason : 'owner rule'}`));
    const cap = d.capabilities.find((c) => c.id === capabilityId);
    if (!cap) refuse(new ConnectorError('INVALID_REQUEST', `${d.name} has no capability called ${String(capabilityId).slice(0, 40)}.`));
    try { throwIfServiceBlocked(d); } catch (error) { refuse(error); }

    const adapter = adapters[id];
    if (adapter) {
      note('call', { connectorId: id, capability: capabilityId, mock: true });
      return { status: 200, mock: true, transportKind: 'mock', ...(await adapter.call(capabilityId, request)) };
    }

    const state = creds.credentialState(id);
    const a = capabilityAvailability(d, cap, { grantedScopes: state.grantedScopes, confirmations: confirmations(id) });
    if (!a.available && a.kind !== 'scope') refuse(new ConnectorError(a.kind === 'plan' ? 'PLAN_REQUIRED' : 'BLOCKED', `${capabilityId}: ${a.reason}`));
    if (!state.connected) refuse(new ConnectorError('AUTH_REQUIRED', `${d.name}: sign in or enter the key first.`));
    if (!a.available) refuse(new ConnectorError('FORBIDDEN_SCOPE', `${capabilityId}: ${a.reason}`));
    if (cap.risk === 'write' && request.ownerApproved !== true) {
      refuse(new ConnectorError('BLOCKED', `${capabilityId} changes something outside. It needs the owner's approval for this exact action (ownerApproved: true).`));
    }
    if (transport.kind === 'denied') refuse(new ConnectorError('BLOCKED', 'The network is switched off for connectors, so nothing was sent.'));

    const url = buildUrl(d, cap, request);
    const idempotent = SAFE_METHODS.has(cap.method) || cap.idempotent === true;
    const send = async (auth) => http.request({
      method: cap.method, url, headers: auth.headers, json: request.body, allowedHosts: d.allowedHosts, secrets: auth.secrets, idempotent,
    });

    let auth = await creds.getAuthHeaders(id);
    let reply;
    try {
      reply = await send(auth);
    } catch (error) {
      if (!(error instanceof ConnectorError) || error.code !== 'AUTH_REQUIRED' || error.status !== 401) {
        note('call', { connectorId: id, capability: capabilityId, ok: false, code: error.code });
        throw error;
      }
      if (d.authKind !== 'oauth') { note('call', { connectorId: id, capability: capabilityId, ok: false, code: 'AUTH_REQUIRED' }); throw error; }
      // The service said 401: refresh once and retry once.
      const fresh = (await creds.refreshAfterRejection(id, auth.token)).reveal();
      auth = { headers: { authorization: `Bearer ${fresh}` }, secrets: [fresh], token: fresh };
      try {
        reply = await send(auth);
      } catch (second) {
        const code = second instanceof ConnectorError && second.status === 401 ? 'AUTH_REQUIRED' : second.code;
        note('call', { connectorId: id, capability: capabilityId, ok: false, code });
        if (code === 'AUTH_REQUIRED') throw new ConnectorError('AUTH_REQUIRED', `${d.name} still refused the new sign-in. Reconnect.`, { status: 401 });
        throw second;
      }
    }
    note('call', { connectorId: id, capability: capabilityId, ok: true });
    return { status: reply.status, mock: false, transportKind: transport.kind, data: reply.data, attempts: reply.attempts };
  }

  // ---- health ------------------------------------------------------------------------
  async function health(id, { params = {} } = {}) {
    const d = def(id);
    const at = now();
    const record = (result) => { const full = { at, transportKind: transport.kind, ...result }; lastHealth.set(id, full); note('health', { connectorId: id, ok: full.ok, checked: full.checked, transportKind: full.transportKind }); return full; };
    const block = serviceBlockOf(d, confirmations(id));
    if (block) return record({ ok: false, checked: false, reason: block.reason });
    if (adapters[id]) return record({ ok: true, checked: true, transportKind: 'mock', reason: 'Mock adapter: sample data only.' });
    if (transport.kind === 'denied') return record({ ok: false, checked: false, reason: 'The network is switched off for connectors, so no check was made.' });
    if (!creds.credentialState(id).connected) return record({ ok: false, checked: false, reason: 'Not connected yet.' });
    const hc = d.healthCheck;
    const mergedParams = { ...(hc.params ?? {}), ...params };
    const needs = (hc.needsParams ?? []).filter((k) => mergedParams[k] === undefined);
    if (needs.length > 0) return record({ ok: false, checked: false, reason: `The health check needs: ${needs.join(', ')}.` });
    try {
      await execute(id, hc.capability, { params: mergedParams, query: hc.query });
      return record({ ok: true, checked: true });
    } catch (error) {
      return record({ ok: false, checked: true, error: { code: error.code ?? 'UPSTREAM', message: error.message } });
    }
  }

  // ---- the rest ------------------------------------------------------------------------
  async function disconnect(id) {
    def(id);
    const result = await creds.disconnect(id);
    lastHealth.delete(id);
    note('disconnect', { connectorId: id, revoked: result.revoked });
    return result;
  }

  function reconnectPlan(id) {
    const d = def(id);
    const state = creds.credentialState(id);
    const needed = !state.connected;
    const steps = d.authKind === 'oauth'
      ? [`1. Open AI-Collector, then Connections, then ${d.name}.`, '2. Press "Reconnect". Your saved client id and secret are kept.', '3. Sign in on the service page that opens and press Allow.', '4. Press "Check connection" to confirm it works.']
      : [`1. Open AI-Collector, then Connections, then ${d.name}.`, '2. Create a new key or token on the service website (see the setup steps).', '3. Type it into the setup screen (never into a chat).', '4. Press "Check connection" to confirm it works.'];
    const warnings = state.refreshWarning ? ['The sign-in runs out within 1 day. Reconnect soon.'] : [];
    if (d.refreshTokenMaxAgeDays) warnings.push(d.testingModeNote ?? `Sign in again every ${d.refreshTokenMaxAgeDays} days.`);
    return { id, needed, reason: needed ? (state.reconnectReason ?? 'Not connected yet.') : 'Connected.', steps, warnings };
  }

  function describe(id) {
    const d = def(id);
    return {
      id: d.id, name: d.name, authKind: d.authKind, freeToSetUp: d.freeToSetUp, costNote: d.costNote,
      endpointsVerified: d.endpointsVerified, verifyBeforeLive: d.verifyBeforeLive, limits: [...d.limits],
      scopes: d.scopes.map((s) => ({ ...s })),
      capabilities: d.capabilities.map((c) => ({ id: c.id, description: c.description, risk: c.risk, main: c.main, ...capabilityAvailability(d, c, { grantedScopes: creds.credentialState(id).grantedScopes, confirmations: confirmations(id) }) })),
      blockedCapabilities: (d.blockedCapabilities ?? []).map((b) => ({ ...b })),
      ownerSteps: [...d.ownerSteps], redirectUri,
      credentials: creds.credentialState(id), confirmations: confirmations(id),
      lastHealth: lastHealth.get(id) ?? null, status: status(id),
    };
  }

  function list() {
    return [...map.values()].map((d) => {
      const s = status(d.id);
      return { id: d.id, name: d.name, authKind: d.authKind, freeToSetUp: d.freeToSetUp, status: s.status, reason: s.reason, nextStep: s.nextStep, warnings: s.warnings };
    });
  }

  return Object.freeze({
    list, describe, status, health, disconnect, reconnectPlan,
    beginAuthorization, completeAuthorization,
    call: execute,
    setClientCredentials: (id, value) => { creds.setClientCredentials(id, value); note('set-client-credentials', { connectorId: id }); },
    setApiKey: (id, key) => { creds.setApiKey(id, key); note('set-api-key', { connectorId: id }); },
    setStaticToken: (id, token) => { creds.setStaticToken(id, token); note('set-static-token', { connectorId: id }); },
    setConfirmation, getConfirmations: confirmations,
    credentialState: (id) => creds.credentialState(id),
    transportKind: transport.kind,
  });
}
