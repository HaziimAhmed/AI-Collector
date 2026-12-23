// The AI Connector behind the bridge (MOCK ONLY). It adds three routes and nothing
// else; it runs the engine's connector with the engine's stand-in provider:
//   GET  /connector/status    provider, caps, spent today. keyHeld is always false.
//   POST /connector/preview   { prompt } -> the masked text, model, estimate, caps and
//                             a `hash` that names exactly what would be sent.
//   POST /connector/run       { prompt, approvedHash } -> runs only when approvedHash
//                             equals the hash of this exact text, as previewed here.
//                             The reply is simulated: no AI is called and nothing is spent.
// There is no way to choose a provider, send a key or switch anything live from here.
// Approval is single-use and bound to the request: a previewed hash approves ONE run of
// exactly that text, within 10 minutes. It is used up when the run starts (also if the
// run then fails); a hash for another text is refused without using anything up.
// The spending book is saved in the local store (ledger), so the caps hold after a restart.
// Every run that starts (done or refused by the connector) writes one audit record:
// provider, model, outcome, cost and the first 16 letters of the text's hash. Never the text.

import { RouteError } from './analyze.mjs';

const MAX_CHARS = 300;
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu;
const LONG_NUMBER = /\+?\p{Nd}(?:[\s().-]?\p{Nd}){9,}/gu;
const tidy = (t) => String(t).replace(EMAIL, '[email]').replace(LONG_NUMBER, '[number]').slice(0, MAX_CHARS);

const only = (body, keys) => {
  const extra = Object.keys(body).filter((k) => !keys.includes(k));
  if (extra.length) throw new RouteError(400, 'invalid-input', 'Unknown fields.', extra.slice(0, 20).map((k) => `body.${tidy(k).slice(0, 60)}: unknown field`));
};

/** Engine refusals become RouteErrors with the engine's own words, masked. */
function refuse(error) {
  if (error instanceof RouteError || error?.name !== 'IntelError') throw error;
  const message = tidy(error.message);
  // Bridge contract §5: anything that needs a stage above the approved one is 423 locked.
  if (/is locked: Stage 2 is not approved/.test(message)) throw new RouteError(423, 'locked', message);
  if (/^Not approved/.test(message)) throw new RouteError(403, 'not-approved', message);
  if (/spending book is not available/.test(message)) throw new RouteError(503, 'store-unavailable', `${message} The local store is closed.`);
  if (/cap/.test(message)) throw new RouteError(429, 'cap-reached', message);
  throw new RouteError(400, 'invalid-input', message);
}

/** engine: the loaded engine modules { createConnector, createMockProvider }. */
export const APPROVAL_TTL_MS = 10 * 60 * 1000;
const MAX_OPEN_APPROVALS = 20;

export function createConnectorRoutes(engine, { ledger, now = () => Date.now() } = {}) {
  let pending = null; // the hash approved for the call in progress
  let busy = false;
  const issued = new Map(); // previewed hash -> expiry time (ms); each one approves a single run
  const connector = engine.createConnector({
    adapter: engine.createMockProvider(),
    approve: async (shown) => typeof pending === 'string' && shown.hash === pending,
    ...(ledger ? { ledger } : {}),
  });
  const issue = (hash) => {
    const t = now();
    for (const [h, until] of issued) if (until < t) issued.delete(h);
    issued.delete(hash);
    issued.set(hash, t + APPROVAL_TTL_MS);
    while (issued.size > MAX_OPEN_APPROVALS) issued.delete(issued.keys().next().value);
  };
  const answer = (engineFunction, result) => ({ engineFunction, live: false, result });
  return {
    GET: { '/connector/status': () => answer('connector.status', connector.status()) },
    POST: {
      '/connector/preview': (body) => {
        only(body, ['prompt']);
        let shown;
        try { shown = connector.preview(body.prompt); } catch (error) { return refuse(error); }
        issue(shown.hash);
        return answer('connector.preview', shown);
      },
      '/connector/run': async (body) => {
        only(body, ['prompt', 'approvedHash']);
        if (typeof body.approvedHash !== 'string' || !/^[0-9a-f]{64}$/.test(body.approvedHash)) {
          throw new RouteError(403, 'not-approved', 'Not approved. Preview the text first, then send its hash as approvedHash. Nothing was sent.');
        }
        if (busy) throw new RouteError(429, 'busy', 'A connector call is already running.');
        let shown;
        try { shown = connector.preview(body.prompt); } catch (error) { return refuse(error); }
        // Bound to the request: a hash for another text is refused and uses nothing up.
        if (shown.hash !== body.approvedHash) throw new RouteError(403, 'not-approved', 'Not approved: this hash names a different text. Nothing was sent.');
        const until = issued.get(body.approvedHash);
        issued.delete(body.approvedHash); // single use: gone from here on, also if the run fails
        if (until === undefined || until < now()) {
          throw new RouteError(403, 'not-approved', 'Not approved: this approval was already used, has expired (10 minutes) or was not previewed here. Preview the text again. Nothing was sent.');
        }
        busy = true;
        pending = body.approvedHash;
        const record = (outcome, extra = {}) => {
          try { ledger?.audit?.('connector.run', { provider: shown.provider, model: shown.model, simulated: shown.simulated, outcome, hash: shown.hash.slice(0, 16), ...extra }); } catch { /* store closed: the run itself was refused already */ }
        };
        try {
          const result = await connector.request(body.prompt);
          record('done', { costUsd: result?.costUsd, realCostUsd: result?.realCostUsd, inputTokens: result?.usage?.inputTokens, outputTokens: result?.usage?.outputTokens });
          return answer('connector.request', result);
        } catch (error) {
          record('refused', { reason: tidy(error?.message ?? error).slice(0, 120) });
          return refuse(error);
        } finally { pending = null; busy = false; }
      },
    },
  };
}
