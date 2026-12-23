// The bridge HTTP handler. Routes:
//   GET /status, GET /agents, GET /tasks, GET /skills, POST /validate/:type (Step 3b)
//   POST /analyze/*, /plan/audience, /recommend, /report, /research (423), /orchestrator/simulate (Step 3D, analyze.mjs)
// createBridge() returns a server that is not listening yet; server.mjs binds
// it to 127.0.0.1:8787 after loading the outbound guard.

import http from 'node:http';
import { LARGE_BODY_LIMIT, LARGE_BODY_ROUTES, LARGE_MAX_VALUES, SECURITY_HEADERS, gate, readJsonBody, refusal, send } from './gate.mjs';
import { loadAnalyzers, loadConnector, loadStore, readEngineFacts } from './engine-access.mjs';
import { createConnectorRoutes } from './connector-routes.mjs';
import { RouteError, createAnalyzeRoutes, isPrivacyRefusal } from './analyze.mjs';
import { createStoreRoutes } from './store-routes.mjs';

export const BRIDGE_PROTOCOL = 1;
const ALL_STAGES = [1, 2, 3, 4, 5];
const MAX_ERRORS = 50;
const MAX_ERROR_CHARS = 300;
const MAX_VALIDATIONS = 4;

/** Builds the GET /status body. Only fixed, allowed fields: no environment, no paths, no secrets. */
export function statusBody(facts, startedAt) {
  const stage = facts.approvedStage ?? 0; // unreadable stage counts as the most locked
  return {
    bridgeProtocol: BRIDGE_PROTOCOL,
    bridge: 'ai-collector-app/bridge (Step 3D)',
    engineCommit: facts.git.commit,
    engineBranch: facts.git.branch,
    approvedStage: facts.approvedStage,
    lockedStages: ALL_STAGES.filter((s) => s > stage),
    pageReading: facts.pageReading,
    contracts: { ...facts.contracts },
    permissions: { ...facts.permissions },
    liveProviders: 0,
    live: false,
    agents: 'placeholder only',
    offers: ['GET /status', 'GET /agents', 'GET /tasks', 'GET /skills', 'POST /validate/:type', 'POST /analyze/competitors', 'POST /analyze/leads', 'POST /analyze/performance', 'POST /plan/audience', 'POST /recommend', 'POST /report', 'POST /research (423 below Stage 2)', 'POST /orchestrator/simulate', 'GET /store/status', 'GET /projects', 'GET /audit', 'POST /projects/create', 'POST /projects/items', 'POST /projects/items/save', 'POST /approvals/record', 'POST /approvals/list', 'POST /store/backup', 'POST /projects/archive', 'POST /projects/restore', 'GET /store/backups', 'POST /store/restore', 'GET /connector/status', 'POST /connector/preview', 'POST /connector/run [mock only]'],
    readAt: startedAt,
    note: 'Engine facts are read once when the bridge starts. Restart the bridge to see an engine change.',
  };
}

// Engine error texts can repeat a field name that was sent in. Hide anything
// that looks like an e-mail address or a phone-like number before answering.
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu;
const LONG_NUMBER = /\+?\p{Nd}(?:[\s().-]?\p{Nd}){9,}/gu; // 10 or more digits, as the engine's own guard
const tidy = (text) => String(text).replace(EMAIL, '[email]').replace(LONG_NUMBER, '[number]').slice(0, MAX_ERROR_CHARS);

export async function createBridge({ dataDir } = {}) {
  const facts = await readEngineFacts();
  const store = createStoreRoutes(await loadStore(), facts, dataDir ? { dataDir } : {});
  const connector = createConnectorRoutes(await loadConnector(), { ledger: store.ledger }); // mock only; its spending book is saved in the store
  const analyze = { ...createAnalyzeRoutes(await loadAnalyzers(), facts), ...connector.POST };
  const startedAt = new Date().toISOString();
  const engineHeaders = {
    'x-ai-collector-stage': String(facts.approvedStage ?? 0),
    'x-ai-collector-engine': facts.git.commit ?? 'unknown',
    'x-ai-collector-bridge': String(BRIDGE_PROTOCOL),
  };
  const ok = (response, body) => send(response, 200, body, { cors: true, extra: engineHeaders });
  const fail = (response, status, code, message, close = false) => send(response, status, refusal(code, message), { cors: true, extra: close ? { ...engineHeaders, Connection: 'close' } : engineHeaders });

  const GET = {
    '/status': () => statusBody(facts, startedAt),
    '/agents': () => ({ roles: structuredClone(facts.roles), registryProblems: [...facts.registryProblems], permissions: { ...facts.permissions } }),
    '/tasks': () => ({ tasks: structuredClone(facts.tasks) }),
    '/skills': () => ({ foundationSkills: structuredClone(facts.foundationSkills), roleSkills: { ...facts.roleSkills } }),
    '/store/status': () => store.status(),
    ...connector.GET, // GET /connector/status
  };

  // A refusal by the privacy guard (engine or store) also says reason: 'privacy', so the app can
  // tell the owner to remove personal data. Status and code stay 400 invalid-input.
  const routeError = (response, error) => send(response, error.status, { error: { code: error.code, message: error.message, details: error.details, ...(isPrivacyRefusal(error) ? { reason: 'privacy' } : {}) } }, { cors: true, extra: engineHeaders });

  async function storeRoute(request, response, path) {
    if (Object.hasOwn(store.GET, path)) {
      try { return ok(response, store.GET[path]()); } catch (error) { if (error instanceof RouteError) return routeError(response, error); throw error; }
    }
    if (validating >= MAX_VALIDATIONS) return fail(response, 429, 'busy', 'Too many requests at once. Try again.');
    validating += 1;
    try {
      const large = LARGE_BODY_ROUTES.includes(path);
      const body = await readJsonBody(request, large ? { limit: LARGE_BODY_LIMIT, maxValues: LARGE_MAX_VALUES } : {});
      if (!('value' in body)) return fail(response, body.status, body.code, body.message, true);
      try { return ok(response, store.POST[path](body.value)); } catch (error) { if (error instanceof RouteError) return routeError(response, error); throw error; }
    } finally {
      validating -= 1;
    }
  }

  async function analyzeRoute(request, response, path) {
    if (validating >= MAX_VALIDATIONS) return fail(response, 429, 'busy', 'Too many checks at once. Try again.');
    validating += 1;
    try {
      const large = LARGE_BODY_ROUTES.includes(path);
      const body = await readJsonBody(request, large ? { limit: LARGE_BODY_LIMIT, maxValues: LARGE_MAX_VALUES } : {});
      if (!('value' in body)) return fail(response, body.status, body.code, body.message, true);
      try {
        const answer = await analyze[path](body.value);
        return ok(response, { engineFunction: answer.engineFunction, live: false, result: answer.result });
      } catch (error) {
        if (error instanceof RouteError) return routeError(response, error);
        throw error;
      }
    } finally {
      validating -= 1;
    }
  }

  let validating = 0;
  async function validate(request, response, type) {
    const validator = facts.validators[type];
    if (!validator) return fail(response, 404, 'not-found', 'No engine checker for this type.');
    if (validating >= MAX_VALIDATIONS) return fail(response, 429, 'busy', 'Too many checks at once. Try again.');
    validating += 1;
    try {
      const body = await readJsonBody(request);
      // A refused body may leave unread bytes: close the connection so they are never read as a new request.
      if (!('value' in body)) return fail(response, body.status, body.code, body.message, true);
      const check = validator.check(body.value);
      const errors = Array.isArray(check?.errors) ? check.errors : [];
      return ok(response, {
        type,
        engineFunction: validator.engineFunction,
        ok: errors.length === 0,
        errors: errors.slice(0, MAX_ERRORS).map(tidy),
        errorCount: errors.length,
        truncated: errors.length > MAX_ERRORS,
      });
    } finally {
      validating -= 1;
    }
  }

  const server = http.createServer(async (request, response) => {
    try {
      const path = gate(request, response, server.address()?.port);
      if (path === null) return;
      if (Object.hasOwn(GET, path)) return ok(response, GET[path]());
      if (path.startsWith('/validate/')) return await validate(request, response, path.slice('/validate/'.length));
      if (Object.hasOwn(analyze, path)) return await analyzeRoute(request, response, path);
      if (Object.hasOwn(store.GET, path) || Object.hasOwn(store.POST, path)) return await storeRoute(request, response, path);
      return fail(response, 404, 'not-found', 'No such endpoint.');
    } catch {
      if (!response.headersSent) send(response, 500, refusal('internal', 'The bridge failed.'));
    }
  });
  // A request Node's own parser refuses (malformed line, '#' in the path, bad
  // headers) still gets the bridge's safety headers, then the connection closes.
  server.on('clientError', (_error, socket) => {
    if (!socket.writable) return socket.destroy();
    const body = JSON.stringify(refusal('invalid-input', 'The request could not be read.'));
    const head = Object.entries({ ...SECURITY_HEADERS, 'Content-Length': Buffer.byteLength(body), Connection: 'close' }).map(([k, v]) => `${k}: ${v}`).join('\r\n');
    socket.end(`HTTP/1.1 400 Bad Request\r\n${head}\r\n\r\n${body}`);
  });
  server.requestTimeout = 5000;
  server.headersTimeout = 5000;
  server.keepAliveTimeout = 2000;
  server.maxConnections = 32;
  server.maxHeadersCount = 50;
  server.on('close', () => store.close());
  return server;
}
