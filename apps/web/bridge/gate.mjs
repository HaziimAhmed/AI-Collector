// The security gate. Every request passes these checks, in this order, before
// any route runs:
//   1. Host must be 127.0.0.1:<port> or localhost:<port>    (DNS rebinding)
//   2. Origin must be exactly http://localhost:8080          (other websites, command line)
//   3. no query string; the address must match a fixed route exactly as typed
//   4. OPTIONS: answer the browser's permission check for that route's method only
//   5. X-AI-Collector-Client: app must be present            (forces the permission check)
//   6. GET routes take no body; then the method must be the route's method
// POST bodies are read separately by readJsonBody() with strict limits.
// A refused request gets no CORS headers when its Host or Origin is wrong, so a
// browser page on another site cannot read the answer.

export const ALLOWED_ORIGIN = 'http://localhost:8080';
export const CLIENT_HEADER = 'x-ai-collector-client';
export const CLIENT_VALUE = 'app';

export const VALIDATE_TYPES = Object.freeze(['research-input', 'research-output', 'audience-plan', 'competitor-input', 'lead-input']);

/** Every route the bridge offers, with its one method. Nothing else exists. */
export const ROUTES = Object.freeze({
  '/status': 'GET',
  '/agents': 'GET',
  '/tasks': 'GET',
  '/skills': 'GET',
  ...Object.fromEntries(VALIDATE_TYPES.map((t) => [`/validate/${t}`, 'POST'])),
  // Step 3D (prototype): engine analyzers. All offline, deterministic, Stage 1.
  '/analyze/competitors': 'POST',
  '/analyze/leads': 'POST',
  '/analyze/performance': 'POST',
  '/plan/audience': 'POST',
  '/recommend': 'POST',
  '/report': 'POST',
  '/research': 'POST', // always 423 below Stage 2: it needs a live provider
  '/orchestrator/simulate': 'POST',
  // The AI Connector, mock only (connector-routes.mjs).
  '/connector/status': 'GET',
  '/connector/preview': 'POST',
  '/connector/run': 'POST',
  // The owner's local project store (store-routes.mjs).
  '/store/status': 'GET',
  '/projects': 'GET',
  '/audit': 'GET',
  '/projects/create': 'POST',
  '/projects/items': 'POST',
  '/projects/items/save': 'POST',
  '/approvals/record': 'POST',
  '/approvals/list': 'POST',
  '/store/backup': 'POST',
  '/projects/archive': 'POST',
  '/projects/restore': 'POST',
  '/store/backups': 'GET',
  '/store/restore': 'POST',
});

/** Larger bodies for routes that take owner exports (lead lists, Ads Manager rows). */
export const LARGE_BODY_ROUTES = Object.freeze(['/analyze/leads', '/analyze/performance', '/recommend', '/report', '/plan/audience', '/projects/items/save']);
export const LARGE_BODY_LIMIT = 1024 * 1024;
export const LARGE_MAX_VALUES = 250000;

export const BODY_LIMIT = 64 * 1024;
export const MAX_DEPTH = 32;
export const MAX_VALUES = 20000;
export const BODY_TIMEOUT_MS = 2000;

export const SECURITY_HEADERS = Object.freeze({
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-site',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'x-ai-collector-live': 'false', // the bridge never says live
});

const CORS_HEADERS = Object.freeze({
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
  'Access-Control-Expose-Headers': 'x-ai-collector-live, x-ai-collector-stage, x-ai-collector-engine, x-ai-collector-bridge',
  Vary: 'Origin',
});

/**
 * Sends one answer. `close` also closes the connection, for a body that was refused.
 * The answer goes out at once, but the connection closes only when the rest of that body has
 * arrived (it is thrown away), or after BODY_TIMEOUT_MS. Closing sooner resets the connection,
 * and a client that is still sending can then lose the answer.
 */
export function send(response, status, body, { cors = false, extra = {}, close = false } = {}) {
  const headers = { ...SECURITY_HEADERS, ...(cors ? CORS_HEADERS : {}), ...extra, ...(close ? { Connection: 'close' } : {}) };
  const text = body === null ? '' : JSON.stringify(body);
  headers['Content-Length'] = Buffer.byteLength(text);
  response.writeHead(status, headers);
  const request = response.req;
  if (!close || request.complete || request.destroyed) { response.end(text); return; }
  response.write(text);
  const finish = () => { clearTimeout(timer); response.end(); };
  const timer = setTimeout(finish, BODY_TIMEOUT_MS);
  request.once('close', finish);
  request.resume();
}

export const refusal = (code, message) => ({ error: { code, message } });

/**
 * Returns the route path when the request may go on, or null when a refusal
 * (or the permission-check answer) was already sent. `port` is the listening port.
 */
export function gate(request, response, port) {
  const host = request.headers.host;
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) {
    send(response, 403, refusal('forbidden', 'This address is not allowed.'));
    return null;
  }
  if (request.headers.origin !== ALLOWED_ORIGIN) {
    send(response, 403, refusal('forbidden', 'Only the AI-Collector app on this computer may call the bridge.'));
    return null;
  }
  const raw = request.url ?? '';
  if (raw.includes('?') || raw.includes('#')) {
    send(response, 400, refusal('invalid-input', 'Query strings are not accepted.'), { cors: true });
    return null;
  }
  // Exact, as typed: no //, /./, %2e, %2f, trailing slash or other capital letters.
  const method = Object.hasOwn(ROUTES, raw) ? ROUTES[raw] : null;
  if (!method) {
    send(response, 404, refusal('not-found', raw.startsWith('/validate/') ? 'No engine checker for this type.' : 'No such endpoint.'), { cors: true });
    return null;
  }
  if (request.method === 'OPTIONS') {
    if (request.headers['access-control-request-method'] !== method) {
      send(response, 404, refusal('not-found', 'No such endpoint for this method.'), { cors: true });
      return null;
    }
    const allowHeaders = method === 'POST' ? `${CLIENT_HEADER}, content-type` : CLIENT_HEADER;
    send(response, 204, null, { cors: true, extra: { 'Access-Control-Allow-Methods': method, 'Access-Control-Allow-Headers': allowHeaders, 'Access-Control-Max-Age': '600' } });
    return null;
  }
  if (request.headers[CLIENT_HEADER] !== CLIENT_VALUE) {
    send(response, 403, refusal('forbidden', 'The client header is missing.'));
    return null;
  }
  const hasBody = Number(request.headers['content-length'] ?? 0) > 0 || request.headers['transfer-encoding'] !== undefined;
  if (method === 'GET' && hasBody) {
    send(response, 413, refusal('too-large', 'This endpoint takes no body.'), { cors: true });
    return null;
  }
  if (request.method !== method) {
    send(response, 405, refusal('method-not-allowed', 'This method is not allowed here.'), { cors: true, extra: { Allow: method } });
    return null;
  }
  return raw;
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Walks the parsed value without recursion: forbidden keys, depth and size. */
function checkShape(root, maxValues = MAX_VALUES) {
  const stack = [[root, 1]];
  let values = 0;
  while (stack.length) {
    const [value, depth] = stack.pop();
    values += 1;
    if (values > maxValues) return 'The item has too many values.';
    if (value === null || typeof value !== 'object') continue;
    if (depth > MAX_DEPTH) return 'The item is nested too deeply.';
    for (const key of Object.keys(value)) {
      if (FORBIDDEN_KEYS.has(key)) return 'The item uses a forbidden key.';
      stack.push([value[key], depth + 1]);
    }
  }
  return null;
}

/**
 * Reads a JSON object body with strict limits. Resolves to { value } or to
 * { status, code, message } (a refusal to send). Never echoes the body.
 */
export function readJsonBody(request, { limit = BODY_LIMIT, maxValues = MAX_VALUES } = {}) {
  const type = String(request.headers['content-type'] ?? '');
  if (!/^application\/json(\s*;\s*charset=utf-8)?$/i.test(type)) return Promise.resolve({ status: 415, code: 'unsupported-media', message: 'The body must be application/json.' });
  if (request.headers['transfer-encoding'] !== undefined) return Promise.resolve({ status: 411, code: 'length-required', message: 'Send the body with a Content-Length.' });
  const lengthText = request.headers['content-length'];
  if (lengthText === undefined || !/^\d+$/.test(lengthText)) return Promise.resolve({ status: 411, code: 'length-required', message: 'Send the body with a Content-Length.' });
  const length = Number(lengthText);
  if (length > limit) return Promise.resolve({ status: 413, code: 'too-large', message: `The body is larger than ${limit} bytes.` });
  if (length === 0) return Promise.resolve({ status: 400, code: 'invalid-input', message: 'The body is empty.' });

  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    let done = false;
    const finish = (result) => { if (!done) { done = true; clearTimeout(timer); resolve(result); } };
    const timer = setTimeout(() => { finish({ status: 408, code: 'timeout', message: 'The body took too long to arrive.' }); request.destroy(); }, BODY_TIMEOUT_MS);
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit || size > length) { finish({ status: 413, code: 'too-large', message: 'The body is larger than allowed.' }); request.destroy(); return; }
      chunks.push(chunk);
    });
    request.on('error', () => finish({ status: 400, code: 'invalid-input', message: 'The body could not be read.' }));
    request.on('aborted', () => finish({ status: 400, code: 'invalid-input', message: 'The body was cut off.' }));
    request.on('end', () => {
      let text;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)); } catch { return finish({ status: 400, code: 'invalid-input', message: 'The body is not valid UTF-8.' }); }
      let value;
      try { value = JSON.parse(text); } catch { return finish({ status: 400, code: 'invalid-input', message: 'The body is not valid JSON.' }); }
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return finish({ status: 400, code: 'invalid-input', message: 'The body must be a JSON object.' });
      const problem = checkShape(value, maxValues);
      if (problem) return finish({ status: 400, code: 'invalid-input', message: problem });
      finish({ value });
    });
  });
}
