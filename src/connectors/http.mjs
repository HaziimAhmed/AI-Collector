// The HTTP client every connector uses, and the "transports" it can run on.
//
// A transport is the part that really talks (or refuses to talk):
//   deniedTransport          refuses everything. THE DEFAULT. No network is ever used.
//   createMockTransport()    answers from a fixed table. kind 'mock'.
//   createFetchTransport()   uses the built-in fetch. kind 'real' (or 'loopback' in tests).
// The client adds: time limits, careful retries, a size limit, a host allow-list,
// https-only, and removal of secrets from every error.

import { ConnectorError, redact, safeUrl } from './errors.mjs';

export { ConnectorError, redact, safeUrl, ERROR_CODES } from './errors.mjs';

export const DEFAULTS = Object.freeze({
  timeoutMs: 15_000,
  retries: 2,
  maxBytes: 1_000_000,
  backoffBaseMs: 200,
  backoffMaxMs: 5_000,
  maxRetryAfterMs: 30_000,
});

const SAFE_METHODS = new Set(['GET', 'HEAD', 'PUT', 'DELETE', 'OPTIONS']);
const SECRET_QUERY_NAMES = /^(access_token|refresh_token|id_token|client_secret|api_key|apikey|key|token|secret|password|code_verifier|x-api-key)$/i;

// ---- Transports --------------------------------------------------------------

// Refuses every request. It counts how often it was asked, so tests can prove that
// "no network" really meant no attempts.
export function createDeniedTransport() {
  const transport = {
    kind: 'denied',
    allowLoopbackForTests: false,
    attempts: 0,
    async request() {
      transport.attempts += 1;
      throw new ConnectorError('BLOCKED', 'Network access is switched off for connectors in this build.');
    },
  };
  return transport;
}
export const deniedTransport = createDeniedTransport();

// routes: { 'GET https://host/path': handler | response }  (query string is ignored when matching)
// A handler gets the request and returns { status, headers?, json? | body? }.
export function createMockTransport(routes = {}) {
  const calls = [];
  const transport = {
    kind: 'mock',
    allowLoopbackForTests: false,
    calls,
    async request(req) {
      const key = `${req.method} ${safeUrl(req.url)}`;
      calls.push({ method: req.method, url: safeUrl(req.url), headers: { ...req.headers }, body: req.body });
      const route = routes[key];
      if (route === undefined) return { status: 404, headers: {}, body: '{"error":"no_mock_route"}' };
      const reply = typeof route === 'function' ? await route(req) : route;
      const body = reply.json !== undefined ? JSON.stringify(reply.json) : (reply.body ?? '');
      return { status: reply.status ?? 200, headers: { ...(reply.headers ?? {}) }, body };
    },
  };
  return transport;
}

function checkTarget(url, allowedHosts, allowLoopback) {
  let parsed;
  try { parsed = new URL(url); } catch { throw new ConnectorError('BLOCKED', 'The address is not valid.'); }
  if (!Array.isArray(allowedHosts) || allowedHosts.length === 0) throw new ConnectorError('BLOCKED', 'No allowed hosts were given, so the request was refused.');
  if (!allowedHosts.includes(parsed.hostname)) throw new ConnectorError('BLOCKED', `The host ${parsed.hostname} is not on the allow-list for this service.`);
  if (parsed.username || parsed.password) throw new ConnectorError('BLOCKED', 'Addresses with a user name or password are refused.');
  if (parsed.protocol === 'https:') return parsed;
  if (parsed.protocol === 'http:' && parsed.hostname === '127.0.0.1' && allowLoopback === true) return parsed;
  throw new ConnectorError('BLOCKED', 'Only https addresses are allowed.');
}

// The real transport. It repeats the safety checks itself (defence in depth).
// allowLoopbackForTests: lets it talk to http://127.0.0.1 and then calls itself
// 'loopback', so a fake local server can never be mistaken for the real service.
export function createFetchTransport({ allowLoopbackForTests = false, fetchImpl = globalThis.fetch } = {}) {
  return {
    kind: allowLoopbackForTests === true ? 'loopback' : 'real',
    allowLoopbackForTests: allowLoopbackForTests === true,
    async request({ method, url, headers, body, signal, allowedHosts, maxBytes = DEFAULTS.maxBytes }) {
      checkTarget(url, allowedHosts, allowLoopbackForTests === true);
      let response;
      try {
        response = await fetchImpl(url, { method, headers, body, signal, redirect: 'manual' });
      } catch (error) {
        if (error?.name === 'AbortError' || signal?.aborted) throw new ConnectorError('TIMEOUT', 'The service did not answer in time.');
        throw new ConnectorError('NETWORK', `Could not reach ${safeUrl(url)}.`);
      }
      const chunks = [];
      let size = 0;
      try {
        if (response.body) {
          for await (const chunk of response.body) {
            size += chunk.length;
            if (size > maxBytes) { try { await response.body.cancel?.(); } catch { /* ignore */ } throw new ConnectorError('BAD_RESPONSE', 'The answer is larger than the size limit.'); }
            chunks.push(Buffer.from(chunk));
          }
        }
      } catch (error) {
        if (error instanceof ConnectorError) throw error;
        if (error?.name === 'AbortError' || signal?.aborted) throw new ConnectorError('TIMEOUT', 'The service did not answer in time.');
        throw new ConnectorError('NETWORK', 'The answer was cut off.');
      }
      const headerObject = {};
      response.headers.forEach((value, name) => { headerObject[name.toLowerCase()] = value; });
      return { status: response.status, headers: headerObject, body: Buffer.concat(chunks).toString('utf8') };
    },
  };
}

// ---- Client ------------------------------------------------------------------

function parseRetryAfter(value, nowMs) {
  if (value === undefined || value === null) return undefined;
  const text = String(value).trim();
  if (/^\d+(\.\d+)?$/.test(text)) return Math.round(Number(text) * 1000);
  const date = Date.parse(text);
  return Number.isNaN(date) ? undefined : Math.max(0, date - nowMs);
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createHttpClient({
  transport = deniedTransport,
  timeoutMs = DEFAULTS.timeoutMs,
  retries = DEFAULTS.retries,
  maxBytes = DEFAULTS.maxBytes,
  now = Date.now,
  sleep = defaultSleep,
  random = Math.random,
} = {}) {
  if (!transport || typeof transport.request !== 'function') throw new TypeError('A transport is needed.');

  async function once(options, secrets, limits) {
    const { method, url, headers, body, allowedHosts } = options;
    const controller = new AbortController();
    let timer;
    const timedOut = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new ConnectorError('TIMEOUT', 'The service did not answer in time.'));
      }, limits.timeoutMs);
    });
    let reply;
    try {
      reply = await Promise.race([
        transport.request({ method, url, headers, body, signal: controller.signal, allowedHosts, maxBytes: limits.maxBytes }),
        timedOut,
      ]);
    } catch (error) {
      if (error instanceof ConnectorError) throw new ConnectorError(error.code, error.message, { secrets, status: error.status });
      throw new ConnectorError('NETWORK', `Could not reach ${safeUrl(url)}.`, { secrets });
    } finally {
      clearTimeout(timer);
    }

    const text = typeof reply.body === 'string' ? reply.body : '';
    if (Buffer.byteLength(text) > limits.maxBytes) throw new ConnectorError('BAD_RESPONSE', 'The answer is larger than the size limit.', { secrets });
    const status = reply.status;
    const replyHeaders = Object.fromEntries(Object.entries(reply.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));

    let data = null;
    if (text.length > 0) {
      try { data = JSON.parse(text); } catch { data = undefined; }
    }

    if (status >= 200 && status < 300) {
      if (data === undefined) {
        if (options.expect === 'text') return { status, headers: replyHeaders, data: text };
        throw new ConnectorError('BAD_RESPONSE', 'The answer was not valid JSON.', { secrets, status });
      }
      return { status, headers: replyHeaders, data };
    }
    if (status >= 300 && status < 400) throw new ConnectorError('BAD_RESPONSE', 'The service tried to redirect. Redirects are refused.', { secrets, status });

    const providerError = data && typeof data === 'object' ? (typeof data.error === 'string' ? data.error : data.error?.code) : undefined;
    const base = { secrets, status, providerError: typeof providerError === 'string' ? providerError : undefined };
    const where = `${method} ${safeUrl(url)}`;
    if (status === 429) throw new ConnectorError('RATE_LIMITED', `${where} was rate limited (429).`, { ...base, retryAfterMs: parseRetryAfter(replyHeaders['retry-after'], now()) });
    if (status >= 500) throw new ConnectorError('UPSTREAM', `${where} failed on the service side (${status}).`, base);
    if (status === 401) throw new ConnectorError('AUTH_REQUIRED', `${where} was refused: sign in again (401).`, base);
    if (status === 403) throw new ConnectorError('FORBIDDEN_SCOPE', `${where} was refused: a permission is missing (403).`, base);
    throw new ConnectorError('UPSTREAM', `${where} was refused (${status}).`, base);
  }

  return Object.freeze({
    transportKind: transport.kind,
    // options: { method, url, headers, json | form | body, allowedHosts, secrets, idempotent,
    //            timeoutMs, retries, maxBytes, expect }
    async request(options = {}) {
      const method = String(options.method ?? 'GET').toUpperCase();
      const secrets = (options.secrets ?? []).filter((s) => typeof s === 'string');
      const parsed = checkTarget(options.url, options.allowedHosts, transport.allowLoopbackForTests === true);
      for (const name of parsed.searchParams.keys()) {
        if (SECRET_QUERY_NAMES.test(name)) throw new ConnectorError('BLOCKED', 'Secrets must go in a header or the body, never in the address.');
      }
      const headers = { accept: 'application/json', ...(options.headers ?? {}) };
      let body;
      if (options.json !== undefined) { body = JSON.stringify(options.json); headers['content-type'] = 'application/json'; }
      else if (options.form !== undefined) { body = new URLSearchParams(options.form).toString(); headers['content-type'] = 'application/x-www-form-urlencoded'; }
      else if (options.body !== undefined) body = options.body;

      const limits = { timeoutMs: options.timeoutMs ?? timeoutMs, maxBytes: options.maxBytes ?? maxBytes };
      const mayRetry = SAFE_METHODS.has(method) || options.idempotent === true;
      const attempts = (mayRetry ? (options.retries ?? retries) : 0) + 1;
      for (let attempt = 0; attempt < attempts; attempt += 1) {
        try {
          const reply = await once({ method, url: options.url, headers, body, allowedHosts: options.allowedHosts, expect: options.expect }, secrets, limits);
          return { ...reply, attempts: attempt + 1 };
        } catch (error) {
          const retryable = error instanceof ConnectorError && ['NETWORK', 'TIMEOUT', 'RATE_LIMITED', 'UPSTREAM'].includes(error.code)
            && (error.code !== 'UPSTREAM' || error.status >= 500 || error.status === undefined);
          if (!retryable || attempt === attempts - 1) throw error;
          const exponential = Math.min(DEFAULTS.backoffMaxMs, DEFAULTS.backoffBaseMs * 2 ** attempt);
          const wait = error.retryAfterMs !== undefined
            ? Math.min(error.retryAfterMs, DEFAULTS.maxRetryAfterMs)
            : exponential + Math.floor(random() * DEFAULTS.backoffBaseMs);
          await sleep(wait);
        }
      }
      throw new ConnectorError('UPSTREAM', 'The request failed.'); // not reachable; keeps the function total
    },
  });
}
