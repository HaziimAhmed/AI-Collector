// Credentials: OAuth sign-in (authorization code + PKCE), api keys and static tokens.
// Everything secret goes into the vault. Nothing secret is returned except as a
// Secret wrapper, and nothing secret is written to an error or an audit entry.
//
// Vault records used for each connector id:
//   client        the app's client id (and secret, when the service has one)
//   tokens        OAuth tokens (access, refresh, expiry, granted scopes)
//   api-key       a key for api-key services
//   static-token  a token for static-token services
//   reconnect     present when the owner must sign in again (the reason is in it)

import { createHash, randomBytes } from 'node:crypto';
import { ConnectorError } from './errors.mjs';
import { Secret } from './vault.mjs';

export const REFRESH_MARGIN_MS = 60_000;           // refresh when the token ends within 60 seconds
export const STATE_TTL_MS = 10 * 60_000;           // a sign-in link is good for 10 minutes
export const REFRESH_WARNING_MS = 24 * 3_600_000;  // warn one day before a weekly sign-in runs out
const DAY_MS = 86_400_000;
const MAX_PENDING = 50;

const b64url = (buf) => Buffer.from(buf).toString('base64url');

// ---- PKCE --------------------------------------------------------------------
export function createCodeVerifier() { return b64url(randomBytes(48)); }               // 64 characters
export function codeChallengeFor(verifier) { return b64url(createHash('sha256').update(verifier).digest()); }

function readJson(vault, id, name) {
  const secret = vault.get(id, name);
  if (!secret) return null;
  try { return JSON.parse(secret.reveal()); } catch { return null; }
}

export function createCredentialService({ vault, transport, http, definitions, now = Date.now, random = randomBytes } = {}) {
  if (!vault || !http || !definitions) throw new TypeError('vault, http and definitions are needed.');
  const pending = new Map();      // state -> { connectorId, verifier, expiresAt, scopes, redirectUri }
  const refreshing = new Map();   // connector id -> promise (single flight)

  const def = (id) => {
    const found = definitions.get(id);
    if (!found) throw new ConnectorError('INVALID_REQUEST', `Unknown connector: ${String(id).slice(0, 30)}.`);
    return found;
  };
  const needOAuth = (id) => { const d = def(id); if (d.authKind !== 'oauth') throw new ConnectorError('INVALID_REQUEST', `${d.name} does not use OAuth sign-in.`); return d; };

  function markReconnect(id, reason) {
    vault.set(id, 'reconnect', reason, { at: now() });
  }
  function clearReconnect(id) { vault.delete(id, 'reconnect'); }

  // ---- storing what the owner types in the setup screen ---------------------
  function setClientCredentials(id, { clientId, clientSecret } = {}) {
    needOAuth(id);
    if (typeof clientId !== 'string' || clientId.trim().length < 3 || clientId.length > 300) throw new ConnectorError('INVALID_REQUEST', 'The client id looks wrong.');
    if (clientSecret !== undefined && (typeof clientSecret !== 'string' || clientSecret.length < 3 || clientSecret.length > 500)) throw new ConnectorError('INVALID_REQUEST', 'The client secret looks wrong.');
    vault.set(id, 'client', JSON.stringify({ clientId: clientId.trim(), clientSecret }), { hasSecret: clientSecret !== undefined });
  }
  function setApiKey(id, key) {
    if (def(id).authKind !== 'api-key') throw new ConnectorError('INVALID_REQUEST', `${def(id).name} does not use an api key.`);
    if (typeof key !== 'string' || !/^[\x21-\x7e]{8,300}$/.test(key)) throw new ConnectorError('INVALID_REQUEST', 'That does not look like an api key.');
    vault.set(id, 'api-key', key, { kind: 'api-key' });
    clearReconnect(id);
  }
  function setStaticToken(id, token) {
    if (def(id).authKind !== 'static-token') throw new ConnectorError('INVALID_REQUEST', `${def(id).name} does not use a static token.`);
    if (typeof token !== 'string' || !/^[\x21-\x7e]{8,2000}$/.test(token)) throw new ConnectorError('INVALID_REQUEST', 'That does not look like a token.');
    vault.set(id, 'static-token', token, { kind: 'static-token' });
    clearReconnect(id);
  }

  // ---- sign-in step 1: the link the owner opens in the browser ---------------
  function buildAuthorizationUrl(id, { scopes, redirectUri } = {}) {
    const d = needOAuth(id);
    const client = readJson(vault, id, 'client');
    if (!client) throw new ConnectorError('AUTH_REQUIRED', 'Type the client id into the setup screen first.');
    if (typeof redirectUri !== 'string' || !/^https?:\/\//.test(redirectUri)) throw new ConnectorError('INVALID_REQUEST', 'A redirect address is needed.');
    if (!Array.isArray(scopes) || scopes.length === 0) throw new ConnectorError('INVALID_REQUEST', 'At least one permission (scope) is needed.');

    for (const [s, entry] of pending) if (entry.expiresAt <= now()) pending.delete(s);
    if (pending.size >= MAX_PENDING) throw new ConnectorError('RATE_LIMITED', 'Too many sign-ins are waiting. Try again in a few minutes.');

    const state = b64url(random(24));
    const verifier = createCodeVerifier();
    pending.set(state, { connectorId: id, verifier, expiresAt: now() + STATE_TTL_MS, scopes: [...scopes], redirectUri });

    const url = new URL(d.authorizeUrl);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set(d.clientIdParam ?? 'client_id', client.clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('scope', scopes.join(d.scopeSeparator ?? ' '));
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', codeChallengeFor(verifier));
    url.searchParams.set('code_challenge_method', 'S256');
    for (const [k, v] of Object.entries(d.authorizeExtraParams ?? {})) url.searchParams.set(k, v);
    return { url: url.toString(), state, expiresAt: now() + STATE_TTL_MS };
  }

  function clientAuth(d, client, form, headers) {
    if (d.tokenAuthStyle === 'basic' && client.clientSecret) {
      headers.authorization = `Basic ${Buffer.from(`${client.clientId}:${client.clientSecret}`).toString('base64')}`;
    } else {
      form[d.clientIdParam ?? 'client_id'] = client.clientId;
      if (client.clientSecret) form.client_secret = client.clientSecret;
    }
  }

  async function tokenRequest(d, client, form) {
    const headers = {};
    clientAuth(d, client, form, headers);
    const secrets = [client.clientSecret, form.code, form.refresh_token, form.code_verifier];
    if (headers.authorization) secrets.push(headers.authorization);
    const reply = await http.request({ method: 'POST', url: d.tokenUrl, headers, form, allowedHosts: d.allowedHosts, secrets });
    return reply.data;
  }

  function readTokenReply(data, requestedScopes) {
    if (!data || typeof data !== 'object' || typeof data.access_token !== 'string' || data.access_token.length < 1 || data.access_token.length > 8192) {
      throw new ConnectorError('BAD_RESPONSE', 'The sign-in answer did not hold a usable access token.');
    }
    const seconds = Number.isFinite(Number(data.expires_in)) && Number(data.expires_in) > 0 ? Number(data.expires_in) : 3600;
    const granted = typeof data.scope === 'string' && data.scope.trim() ? data.scope.split(/[\s,]+/).filter(Boolean) : requestedScopes;
    return { accessToken: data.access_token, refreshToken: typeof data.refresh_token === 'string' && data.refresh_token ? data.refresh_token : undefined, expiresInMs: seconds * 1000, scopes: granted };
  }

  // ---- sign-in step 2: the owner came back with ?state=...&code=... ----------
  async function completeAuthorization({ state, code, connectorId } = {}) {
    const entry = typeof state === 'string' ? pending.get(state) : undefined;
    if (entry) pending.delete(state);                                   // single use, even when it fails
    if (!entry) throw new ConnectorError('AUTH_REQUIRED', 'This sign-in link is unknown or was already used. Start again.');
    if (entry.expiresAt <= now()) throw new ConnectorError('AUTH_REQUIRED', 'This sign-in link ran out of time (10 minutes). Start again.');
    if (connectorId !== undefined && connectorId !== entry.connectorId) throw new ConnectorError('AUTH_REQUIRED', 'This sign-in link belongs to a different service.');
    if (typeof code !== 'string' || code.length < 1 || code.length > 2000) throw new ConnectorError('AUTH_REQUIRED', 'The sign-in did not return a code.');

    const d = needOAuth(entry.connectorId);
    const client = readJson(vault, entry.connectorId, 'client');
    if (!client) throw new ConnectorError('AUTH_REQUIRED', 'The client id is no longer stored. Start again.');
    const data = await tokenRequest(d, client, {
      grant_type: 'authorization_code', code, redirect_uri: entry.redirectUri, code_verifier: entry.verifier,
    });
    const t = readTokenReply(data, entry.scopes);
    const at = now();
    saveTokens(entry.connectorId, { accessToken: t.accessToken, refreshToken: t.refreshToken, expiresAt: at + t.expiresInMs, scopes: t.scopes, obtainedAt: at, refreshIssuedAt: at });
    clearReconnect(entry.connectorId);
    return { connectorId: entry.connectorId, scopes: t.scopes, hasRefreshToken: t.refreshToken !== undefined };
  }

  function saveTokens(id, tokens) {
    vault.set(id, 'tokens', JSON.stringify(tokens), { expiresAt: tokens.expiresAt, scopes: tokens.scopes });
  }

  // ---- refresh -----------------------------------------------------------------
  function refreshExpiry(d, tokens) {
    if (!d.refreshTokenMaxAgeDays || !tokens.refreshToken) return null;
    return tokens.refreshIssuedAt + d.refreshTokenMaxAgeDays * DAY_MS;
  }

  async function doRefresh(id, d, expiredAccess) {
    let tokens = readJson(vault, id, 'tokens');
    if (!tokens) throw new ConnectorError('AUTH_REQUIRED', `${d.name} is not connected.`);
    if (expiredAccess !== undefined && tokens.accessToken !== expiredAccess) return tokens; // someone already refreshed
    if (!tokens.refreshToken) {
      markReconnect(id, 'The access token ended and this service gave no refresh token.');
      vault.delete(id, 'tokens');
      throw new ConnectorError('AUTH_REQUIRED', `${d.name}: sign in again (the access ended).`);
    }
    const client = readJson(vault, id, 'client');
    if (!client) throw new ConnectorError('AUTH_REQUIRED', 'The client id is not stored. Enter it in the setup screen.');
    let data;
    try {
      data = await tokenRequest(d, client, { grant_type: 'refresh_token', refresh_token: tokens.refreshToken });
    } catch (error) {
      if (error instanceof ConnectorError && (error.providerError === 'invalid_grant' || error.providerError === 'invalid_token')) {
        vault.delete(id, 'tokens');
        markReconnect(id, 'The service no longer accepts the saved sign-in (invalid_grant).');
        throw new ConnectorError('AUTH_REQUIRED', `${d.name}: the saved sign-in was rejected. Sign in again.`);
      }
      throw error;
    }
    const t = readTokenReply(data, tokens.scopes);
    const at = now();
    const rotated = t.refreshToken !== undefined && t.refreshToken !== tokens.refreshToken;
    tokens = {
      accessToken: t.accessToken,
      refreshToken: t.refreshToken ?? tokens.refreshToken,
      expiresAt: at + t.expiresInMs,
      scopes: typeof data.scope === 'string' ? t.scopes : tokens.scopes,
      obtainedAt: at,
      refreshIssuedAt: rotated ? at : tokens.refreshIssuedAt,
    };
    saveTokens(id, tokens);
    return tokens;
  }

  // One refresh at a time per connector: ten callers at once cause ONE request.
  function refreshSingleFlight(id, d, expiredAccess) {
    let flight = refreshing.get(id);
    if (!flight) {
      flight = doRefresh(id, d, expiredAccess).finally(() => refreshing.delete(id));
      refreshing.set(id, flight);
    }
    return flight;
  }

  function checkRefreshAge(id, d, tokens) {
    const end = refreshExpiry(d, tokens);
    if (end !== null && now() >= end) {
      vault.delete(id, 'tokens');
      markReconnect(id, `The weekly sign-in ran out (${d.refreshTokenMaxAgeDays} days). Sign in again.`);
      throw new ConnectorError('AUTH_REQUIRED', `${d.name}: the sign-in is older than ${d.refreshTokenMaxAgeDays} days. Sign in again.`);
    }
  }

  // Returns a Secret holding a valid access token (refreshing first if needed).
  async function getAccessToken(id) {
    const d = needOAuth(id);
    let tokens = readJson(vault, id, 'tokens');
    if (!tokens) throw new ConnectorError('AUTH_REQUIRED', `${d.name} is not connected. Sign in first.`);
    checkRefreshAge(id, d, tokens);
    if (tokens.expiresAt - now() <= REFRESH_MARGIN_MS) tokens = await refreshSingleFlight(id, d);
    return new Secret(tokens.accessToken);
  }

  // The service said 401 for this token: refresh once (unless someone else already did).
  async function refreshAfterRejection(id, rejectedToken) {
    const d = needOAuth(id);
    const tokens = readJson(vault, id, 'tokens');
    if (tokens) checkRefreshAge(id, d, tokens);
    const fresh = await refreshSingleFlight(id, d, rejectedToken);
    return new Secret(fresh.accessToken);
  }

  // ---- headers for a call ------------------------------------------------------
  // Returns { headers, secrets, token } or throws AUTH_REQUIRED.
  async function getAuthHeaders(id) {
    const d = def(id);
    if (d.authKind === 'oauth') {
      const token = (await getAccessToken(id)).reveal();
      return { headers: { authorization: `Bearer ${token}` }, secrets: [token], token };
    }
    const name = d.authKind === 'api-key' ? 'api-key' : 'static-token';
    const secret = vault.get(id, name);
    if (!secret) throw new ConnectorError('AUTH_REQUIRED', `${d.name} has no ${d.authKind === 'api-key' ? 'api key' : 'token'} saved.`);
    const value = secret.reveal();
    const headerName = (d.authKind === 'api-key' ? d.apiKeyHeader : d.tokenHeader) ?? 'authorization';
    const prefix = (d.authKind === 'static-token' ? d.tokenPrefix : d.apiKeyPrefix) ?? (headerName.toLowerCase() === 'authorization' ? 'Bearer ' : '');
    return { headers: { [headerName.toLowerCase()]: `${prefix}${value}` }, secrets: [value], token: value };
  }

  // ---- what the screens may show -------------------------------------------------
  function credentialState(id) {
    const d = def(id);
    const at = now();
    const reconnect = vault.get(id, 'reconnect');
    const base = { kind: d.authKind, connected: false, hasClient: vault.has(id, 'client'), reconnectNeeded: reconnect !== null, reconnectReason: reconnect?.reveal() ?? null, grantedScopes: [], accessExpiresAt: null, refreshExpired: false, refreshExpiresAt: null, refreshWarning: false };
    if (d.authKind === 'api-key') return { ...base, connected: vault.has(id, 'api-key') };
    if (d.authKind === 'static-token') return { ...base, connected: vault.has(id, 'static-token') };
    const tokens = readJson(vault, id, 'tokens');
    if (!tokens) return base;
    const end = refreshExpiry(d, tokens);
    const refreshExpired = end !== null && at >= end;
    const stuck = !tokens.refreshToken && tokens.expiresAt <= at;
    return {
      ...base,
      connected: !refreshExpired && !stuck && !base.reconnectNeeded,
      grantedScopes: [...tokens.scopes],
      accessExpiresAt: tokens.expiresAt,
      refreshExpired: refreshExpired || stuck,
      refreshExpiresAt: end,
      refreshWarning: end !== null && !refreshExpired && end - at <= REFRESH_WARNING_MS,
    };
  }

  // ---- ending a connection -----------------------------------------------------------
  // Tries to tell the service (only when the network is allowed), then always forgets locally.
  async function disconnect(id) {
    const d = def(id);
    let revoked = false;
    if (d.authKind === 'oauth' && d.revokeUrl && transport.kind !== 'denied') {
      const tokens = readJson(vault, id, 'tokens');
      const client = readJson(vault, id, 'client');
      if (tokens) {
        try {
          const form = { token: tokens.refreshToken ?? tokens.accessToken };
          if (client) form.client_id = client.clientId;
          await http.request({ method: 'POST', url: d.revokeUrl, form, allowedHosts: d.allowedHosts, secrets: [form.token], expect: 'text' });
          revoked = true;
        } catch { revoked = false; }
      }
    }
    for (const name of ['tokens', 'api-key', 'static-token', 'reconnect']) vault.delete(id, name);
    return { revoked };
  }

  function forgetClient(id) { def(id); vault.delete(id, 'client'); }

  return Object.freeze({
    setClientCredentials, setApiKey, setStaticToken, forgetClient,
    buildAuthorizationUrl, completeAuthorization,
    getAccessToken, refreshAfterRejection, getAuthHeaders,
    credentialState, disconnect,
    pendingCount: () => pending.size,
  });
}
