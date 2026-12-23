// A fake provider that runs on this computer only (127.0.0.1, a free port).
// It is a REAL http server, so tests use real sockets and real HTTP, but it is
// NOT a real service: its transport calls itself kind 'loopback', and the status
// rules never show LIVE for it. For tests and screens only.
//
// Switches (provider.behave): rateLimit (next N answers are 429), serverError
// (next N are 503), slowMs (wait before answering), retryAfterSeconds.

import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { createFetchTransport } from './http.mjs';

const FORBIDDEN_PORTS = new Set([8080, 8787]);
const b64url = (buf) => Buffer.from(buf).toString('base64url');

function readBody(req, limit = 1_000_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too big')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function listenOnFreePort(server) {
  for (let tries = 0; tries < 20; tries += 1) {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolve(); }); });
    const { port } = server.address();
    if (!FORBIDDEN_PORTS.has(port)) return port;
    await new Promise((resolve) => server.close(resolve));
  }
  throw new Error('Could not find a free port.');
}

export async function createLoopbackFakeProvider({ expiresIn = 3600, rotateRefresh = false, apiKey = 'test-key-not-real-0001' } = {}) {
  const codes = new Map();            // code -> { challenge, redirectUri, scope }
  const accessTokens = new Set();     // valid access tokens
  const refreshTokens = new Map();    // refresh token -> scope
  const acceptedKeys = new Set([apiKey]);  // keys and static tokens this fake accepts
  const stats = { total: 0, authorize: 0, token: 0, exchange: 0, refresh: 0, api: 0, revoke: 0 };
  const behave = { rateLimit: 0, serverError: 0, slowMs: 0, retryAfterSeconds: 0, expiresIn, rotateRefresh, issueRefreshToken: true };
  const seen = { lastApiHeaders: null, lastApiUrl: null, lastApiBody: null, lastTokenForm: null, tokenForms: [] };
  let counter = 0;

  function issue(scope, { withRefresh, oldRefresh }) {
    counter += 1;
    const access = `fake-access-${counter}-${randomBytes(6).toString('hex')}`;
    accessTokens.add(access);
    const body = { access_token: access, token_type: 'Bearer', expires_in: behave.expiresIn, scope };
    if (withRefresh) {
      if (oldRefresh && behave.rotateRefresh) refreshTokens.delete(oldRefresh);
      const refresh = oldRefresh && !behave.rotateRefresh ? oldRefresh : `fake-refresh-${counter}-${randomBytes(6).toString('hex')}`;
      refreshTokens.set(refresh, scope);
      if (!oldRefresh || behave.rotateRefresh) body.refresh_token = refresh;
    }
    return body;
  }

  const server = createServer(async (req, res) => {
    stats.total += 1;
    const url = new URL(req.url, 'http://127.0.0.1');
    const send = (status, json, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(JSON.stringify(json));
    };
    try {
      if (url.pathname === '/authorize') {
        stats.authorize += 1;
        const q = url.searchParams;
        if (q.get('response_type') !== 'code' || q.get('code_challenge_method') !== 'S256' || !q.get('code_challenge') || !q.get('state') || !q.get('redirect_uri')) {
          return send(400, { error: 'invalid_request' });
        }
        const code = `fake-code-${randomBytes(6).toString('hex')}`;
        codes.set(code, { challenge: q.get('code_challenge'), redirectUri: q.get('redirect_uri'), scope: q.get('scope') ?? '' });
        return send(200, { code, state: q.get('state'), redirect_uri: q.get('redirect_uri') });
      }

      if (behave.slowMs > 0) await new Promise((r) => setTimeout(r, behave.slowMs));

      if (url.pathname === '/token' || url.pathname.startsWith('/api/')) {
        if (behave.rateLimit > 0) { behave.rateLimit -= 1; return send(429, { error: 'rate_limited' }, { 'retry-after': String(behave.retryAfterSeconds) }); }
        if (behave.serverError > 0) { behave.serverError -= 1; return send(503, { error: 'unavailable' }); }
      }

      if (url.pathname === '/token' && req.method === 'POST') {
        stats.token += 1;
        const form = Object.fromEntries(new URLSearchParams(await readBody(req)));
        seen.lastTokenForm = form;
        seen.tokenForms.push(form);
        if (form.grant_type === 'authorization_code') {
          stats.exchange += 1;
          const entry = codes.get(form.code);
          codes.delete(form.code); // a code works once
          const proof = form.code_verifier ? b64url(createHash('sha256').update(form.code_verifier).digest()) : null;
          if (!entry || proof !== entry.challenge || form.redirect_uri !== entry.redirectUri) return send(400, { error: 'invalid_grant' });
          return send(200, issue(entry.scope, { withRefresh: behave.issueRefreshToken }));
        }
        if (form.grant_type === 'refresh_token') {
          stats.refresh += 1;
          const scope = refreshTokens.get(form.refresh_token);
          if (scope === undefined) return send(400, { error: 'invalid_grant' });
          return send(200, issue(scope, { withRefresh: true, oldRefresh: form.refresh_token }));
        }
        return send(400, { error: 'unsupported_grant_type' });
      }

      if (url.pathname === '/revoke' && req.method === 'POST') {
        stats.revoke += 1;
        const form = Object.fromEntries(new URLSearchParams(await readBody(req)));
        accessTokens.delete(form.token);
        refreshTokens.delete(form.token);
        return send(200, {});
      }

      if (url.pathname.startsWith('/api/')) {
        stats.api += 1;
        seen.lastApiHeaders = { ...req.headers };
        seen.lastApiUrl = req.url;
        const text = await readBody(req);
        seen.lastApiBody = text.length > 0 ? text : null;
        const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
        const okBearer = bearer !== undefined && accessTokens.has(bearer);
        const okKey = acceptedKeys.has(req.headers['x-api-key']) || acceptedKeys.has(req.headers['x-mc-auth']) || (bearer !== undefined && acceptedKeys.has(bearer));
        if (!okBearer && !okKey) return send(401, { error: 'unauthorized' });
        return send(200, { ok: true, fake: true, path: url.pathname, method: req.method, items: [{ id: 'fake-1' }] });
      }
      return send(404, { error: 'not_found' });
    } catch {
      return send(500, { error: 'fake_provider_failure' });
    }
  });

  const port = await listenOnFreePort(server);
  const origin = `http://127.0.0.1:${port}`;

  return {
    kind: 'loopback',
    host: '127.0.0.1',
    port,
    origin,
    apiKey,
    stats,
    behave,
    seen,
    transport: createFetchTransport({ allowLoopbackForTests: true }),
    // Makes every access token handed out so far stop working (the service "forgets" them).
    // Makes the fake accept one more api key or static token (for api-key and static-token services).
    acceptToken(value) { acceptedKeys.add(value); },
    invalidateAccessTokens() { accessTokens.clear(); },
    // Makes every refresh token stop working (the owner revoked access).
    invalidateRefreshTokens() { refreshTokens.clear(); },
    // A copy of a catalog definition that points at this fake server.
    definition(def) {
      const capabilities = def.capabilities.map((c) => { const { base: _unused, ...rest } = c; return rest; });
      return Object.freeze({
        ...def,
        authorizeUrl: def.authKind === 'oauth' ? `${origin}/authorize` : def.authorizeUrl,
        tokenUrl: def.authKind === 'oauth' ? `${origin}/token` : def.tokenUrl,
        revokeUrl: def.authKind === 'oauth' ? `${origin}/revoke` : def.revokeUrl,
        apiBase: `${origin}/api`,
        allowedHosts: Object.freeze(['127.0.0.1']),
        capabilities: Object.freeze(capabilities.map((c) => Object.freeze(c))),
        endpointsVerified: false,
      });
    },
    close() { return new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()); }); },
  };
}
