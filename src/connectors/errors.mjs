// Errors and secret-hiding for the connector layer.
// Every error message passes through redact() before it is stored, so a token or
// key can not leak into a log or a screen by accident.

export const ERROR_CODES = Object.freeze([
  'AUTH_REQUIRED',     // no credentials, or the service rejected them: sign in again
  'FORBIDDEN_SCOPE',   // the permission (scope) was not granted
  'RATE_LIMITED',      // too many requests
  'UPSTREAM',          // the service answered with an error
  'TIMEOUT',           // no answer in time
  'NETWORK',           // could not reach the service
  'BAD_RESPONSE',      // the answer was not usable (too big, not JSON, redirect)
  'BLOCKED',           // refused on purpose (owner rule, allow-list, approval)
  'PLAN_REQUIRED',     // needs a paid plan the owner has not confirmed
  'INVALID_REQUEST',   // the caller asked for something that does not exist or is incomplete
]);

const HIDDEN = '[redacted]';

// Words that name a secret when they appear as name=value or "name":"value".
const SECRET_NAMES = 'access_token|refresh_token|id_token|client_secret|client_key|api_key|apikey|x-api-key|x-mc-auth|authorization|code_verifier|password|secret|token|key|code';
const PAIR = new RegExp(`((?:["']?)(?:${SECRET_NAMES})(?:["']?)\\s*[=:]\\s*["']?)([^&"'\\s,}]+)`, 'gi');
const SCHEME = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi;

// Hides known secret values and anything that looks like one.
export function redact(text, secrets = []) {
  let out = String(text ?? '');
  for (const s of secrets) {
    if (typeof s === 'string' && s.length >= 6) out = out.split(s).join(HIDDEN);
  }
  out = out.replace(SCHEME, `$1 ${HIDDEN}`);
  out = out.replace(PAIR, `$1${HIDDEN}`);
  return out;
}

// A web address with the query string and any user info removed.
export function safeUrl(url) {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    return '[invalid address]';
  }
}

export class ConnectorError extends Error {
  constructor(code, message, { status, providerError, retryAfterMs, secrets = [] } = {}) {
    super(redact(message, secrets));
    this.name = 'ConnectorError';
    this.code = ERROR_CODES.includes(code) ? code : 'UPSTREAM';
    if (status !== undefined) this.status = status;
    if (typeof providerError === 'string' && /^[\w.-]{1,64}$/.test(providerError)) this.providerError = providerError;
    if (retryAfterMs !== undefined) this.retryAfterMs = retryAfterMs;
  }
}

export class VaultError extends Error {
  constructor(message) {
    super(redact(message));
    this.name = 'VaultError';
  }
}
