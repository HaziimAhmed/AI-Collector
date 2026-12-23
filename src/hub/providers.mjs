// Provider definitions: how to build a request for each paid AI provider and how
// to read its answer. Paid calls stay OFF in this delivery:
//   - liveCallsAllowed() needs stage, key AND owner authorization, and is still
//     false because DELIVERY_LOCK is on.
//   - complete() checks that gate FIRST. If it fails it throws LiveLocked before
//     any key is read or any request is built.
//   - the transport is injected; the default is a denied one.
// Prices below are PLACEHOLDERS from 2026-12-14 and are NOT verified.

import { redact } from '../intel/safe.mjs';
import { LiveLocked, ProviderError, HubError } from './errors.mjs';
import { createDeniedTransport, assertTransport } from './transport.mjs';

// This delivery never allows a live call. Changing it is a code change that needs the owner's approval.
export const DELIVERY_LOCK = true;
export const LIVE_STAGE = 2;

export function liveCallsAllowed({ stage, keyPresent, ownerAuthorization } = {}) {
  const all = Number.isInteger(stage) && stage >= LIVE_STAGE && keyPresent === true && ownerAuthorization === true;
  return all && DELIVERY_LOCK === false;
}

// Plain-English list of what is missing (for status and error messages).
export function liveCallsWhyNot({ stage, keyPresent, ownerAuthorization } = {}) {
  const why = [];
  if (!(Number.isInteger(stage) && stage >= LIVE_STAGE)) why.push(`Stage ${LIVE_STAGE} is not approved (approved: Stage ${stage}).`);
  if (keyPresent !== true) why.push('No key is held.');
  if (ownerAuthorization !== true) why.push('The owner has not authorized live calls.');
  if (DELIVERY_LOCK) why.push('This delivery keeps live calls locked.');
  return why;
}

export const PRICING_CHECKED = '2026-12-14';

// tier -> { model, inputPerM, outputPerM } (US dollars per million tokens).
const DEFS = {
  anthropic: {
    id: 'anthropic', name: 'Anthropic', endpoint: 'https://api.anthropic.com/v1/messages',
    tiers: {
      small: { model: 'claude-haiku-4-5', inputPerM: 1, outputPerM: 5 },
      medium: { model: 'claude-sonnet-4-5', inputPerM: 3, outputPerM: 15 },
      large: { model: 'claude-opus-4-5', inputPerM: 5, outputPerM: 25 },
    },
  },
  openai: {
    id: 'openai', name: 'OpenAI', endpoint: 'https://api.openai.com/v1/chat/completions',
    tiers: {
      small: { model: 'gpt-4o-mini', inputPerM: 0.15, outputPerM: 0.6 },
      medium: { model: 'gpt-4o', inputPerM: 2.5, outputPerM: 10 },
    },
  },
};

export const PRICING = Object.freeze({
  checked: PRICING_CHECKED,
  pricesVerified: false,
  modelIdsVerified: false,
  note: 'Placeholder list prices and model names. Check the provider price page before any real use.',
});

// Providers that are only listed so the owner can see what could come later.
export const CATALOGUE_PROVIDERS = Object.freeze([
  Object.freeze({ id: 'google-gemini', name: 'Google Gemini', implemented: false, status: 'BLOCKED', reason: 'Not implemented: no request builder exists for this provider.' }),
  Object.freeze({ id: 'mistral', name: 'Mistral', implemented: false, status: 'BLOCKED', reason: 'Not implemented: no request builder exists for this provider.' }),
]);

export const LIVE_PROVIDER_IDS = Object.freeze(Object.keys(DEFS));
const MAX_PROMPT_CHARS = 20_000;
const MAX_SYSTEM_CHARS = 4_000;
const MAX_REPLY_CHARS = 100_000;

const isCount = (n) => Number.isInteger(n) && n >= 0;

// ---- request builders (pure: no key is read here, the caller passes it in) ----
function endpointFor(def, baseUrl) {
  if (baseUrl === undefined) return def.endpoint;
  let base;
  try { base = new URL(baseUrl); } catch { throw new HubError('baseUrl is not a valid address.', 'BAD_URL'); }
  if (!['http:', 'https:'].includes(base.protocol)) throw new HubError('baseUrl must be http or https.', 'BAD_URL');
  return new URL(new URL(def.endpoint).pathname, base).toString();
}

function checkParams(def, { tier, system, prompt, maxTokens = 1000 }) {
  const t = def.tiers[tier];
  if (!t) throw new HubError(`${def.id} has no tier "${String(tier).slice(0, 20)}". Choose: ${Object.keys(def.tiers).join(', ')}.`, 'BAD_TIER');
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > MAX_PROMPT_CHARS) throw new HubError(`The prompt must be text of 1 to ${MAX_PROMPT_CHARS} letters.`, 'BAD_PROMPT');
  if (system !== undefined && (typeof system !== 'string' || system.length > MAX_SYSTEM_CHARS)) throw new HubError(`The system text must be text of at most ${MAX_SYSTEM_CHARS} letters.`, 'BAD_PROMPT');
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 4096) throw new HubError('maxTokens must be a whole number from 1 to 4096.', 'BAD_LIMIT');
  return t;
}

const BUILDERS = {
  anthropic(def, params, key, baseUrl) {
    const t = checkParams(def, params);
    const body = { model: t.model, max_tokens: params.maxTokens ?? 1000, messages: [{ role: 'user', content: params.prompt }] };
    if (params.system) body.system = params.system;
    return {
      method: 'POST', url: endpointFor(def, baseUrl), timeoutMs: params.timeoutMs ?? 30_000,
      headers: { 'content-type': 'application/json', 'anthropic-version': '2023-06-01', 'x-api-key': key },
      body: JSON.stringify(body),
    };
  },
  openai(def, params, key, baseUrl) {
    const t = checkParams(def, params);
    const messages = [];
    if (params.system) messages.push({ role: 'system', content: params.system });
    messages.push({ role: 'user', content: params.prompt });
    return {
      method: 'POST', url: endpointFor(def, baseUrl), timeoutMs: params.timeoutMs ?? 30_000,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: t.model, max_tokens: params.maxTokens ?? 1000, messages }),
    };
  },
};

// ---- response parsers ----
function parseBody(res) {
  if (res === null || typeof res !== 'object' || !Number.isInteger(res.status)) throw new ProviderError('The transport gave no usable response.');
  let json;
  try { json = typeof res.body === 'string' ? JSON.parse(res.body) : res.body; } catch { json = undefined; }
  return json;
}

function failFor(res, json) {
  const s = res.status;
  const detail = redact(String(json?.error?.message ?? json?.error?.type ?? '')).slice(0, 120);
  const suffix = detail ? ` (${detail})` : '';
  if (s === 401 || s === 403) throw new ProviderError(`The provider refused the key (status ${s}).${suffix}`, { kind: 'auth', status: s });
  if (s === 429) throw new ProviderError(`The provider says slow down (status 429).${suffix}`, { kind: 'rate-limit', status: s });
  if (s >= 500) throw new ProviderError(`The provider had a server problem (status ${s}).${suffix}`, { kind: 'server', status: s });
  throw new ProviderError(`The provider rejected the request (status ${s}).${suffix}`, { kind: 'bad-request', status: s });
}

const PARSERS = {
  anthropic(def, res) {
    const json = parseBody(res);
    if (res.status < 200 || res.status >= 300) failFor(res, json);
    const parts = Array.isArray(json?.content) ? json.content.filter((c) => c?.type === 'text' && typeof c.text === 'string') : [];
    const u = json?.usage;
    if (!parts.length || !(isCount(u?.input_tokens) && isCount(u?.output_tokens))) throw new ProviderError('The answer was not in the expected form (text or usage missing).');
    const text = parts.map((c) => c.text).join('');
    if (text.length > MAX_REPLY_CHARS) throw new ProviderError('The answer was too long.');
    return { text, usage: { inputTokens: u.input_tokens, outputTokens: u.output_tokens }, model: String(json.model ?? '').slice(0, 80), stopReason: String(json.stop_reason ?? '').slice(0, 40) };
  },
  openai(def, res) {
    const json = parseBody(res);
    if (res.status < 200 || res.status >= 300) failFor(res, json);
    const choice = Array.isArray(json?.choices) ? json.choices[0] : undefined;
    const u = json?.usage;
    if (typeof choice?.message?.content !== 'string' || !(isCount(u?.prompt_tokens) && isCount(u?.completion_tokens))) throw new ProviderError('The answer was not in the expected form (text or usage missing).');
    if (choice.message.content.length > MAX_REPLY_CHARS) throw new ProviderError('The answer was too long.');
    return { text: choice.message.content, usage: { inputTokens: u.prompt_tokens, outputTokens: u.completion_tokens }, model: String(json.model ?? '').slice(0, 80), stopReason: String(choice.finish_reason ?? '').slice(0, 40) };
  },
};

// Pure helpers the router and the tests use.
export function buildRequest(providerId, params, key, { baseUrl } = {}) {
  const def = DEFS[providerId];
  if (!def) throw new HubError(`Unknown provider: ${String(providerId).slice(0, 30)}`, 'UNKNOWN_PROVIDER');
  if (typeof key !== 'string' || !key) throw new HubError('A key text is needed to build a request.', 'NO_KEY');
  return BUILDERS[providerId](def, params, key, baseUrl);
}

export function parseResponse(providerId, res) {
  const def = DEFS[providerId];
  if (!def) throw new HubError(`Unknown provider: ${String(providerId).slice(0, 30)}`, 'UNKNOWN_PROVIDER');
  return PARSERS[providerId](def, res);
}

export function estimateCostUsd(providerId, tier, { inputTokens = 0, outputTokens = 0 } = {}) {
  const t = DEFS[providerId]?.tiers?.[tier];
  if (!t) throw new HubError(`No price for ${providerId}/${tier}.`, 'BAD_TIER');
  return (inputTokens * t.inputPerM + outputTokens * t.outputPerM) / 1_000_000;
}

// Hides the key in a request, for logs.
export function redactRequest(req) {
  const headers = {};
  for (const [k, v] of Object.entries(req.headers ?? {})) headers[k] = /key|authorization/i.test(k) ? '[key hidden]' : v;
  return { method: req.method, url: req.url, headers, bodyLetters: String(req.body ?? '').length };
}

// Runs a built request through a transport and parses the answer. Plain plumbing:
// it has no gate of its own, so only complete() (which has one) is used by the hub.
export async function sendAndParse(providerId, transport, request) {
  assertTransport(transport);
  const res = await transport.request(request);
  return parseResponse(providerId, res);
}

// A live provider object. `gate()` says what the situation is right now:
// { stage, keyPresent, ownerAuthorization }.
export function createProvider(id, { transport = createDeniedTransport(), keys, gate } = {}) {
  const def = DEFS[id];
  if (!def) throw new HubError(`Unknown provider: ${String(id).slice(0, 30)}`, 'UNKNOWN_PROVIDER');
  assertTransport(transport);
  if (typeof gate !== 'function') throw new HubError('A provider needs a gate() function.', 'NO_GATE');
  return Object.freeze({
    id, name: def.name, kind: 'live', endpoint: def.endpoint, implemented: true,
    tiers: Object.freeze(Object.fromEntries(Object.entries(def.tiers).map(([k, v]) => [k, Object.freeze({ ...v })]))),
    estimateCostUsd: (tier, usage) => estimateCostUsd(id, tier, usage),
    async complete(params, { baseUrl } = {}) {
      const ctx = gate(id);
      if (!liveCallsAllowed(ctx)) throw new LiveLocked(id, liveCallsWhyNot(ctx)); // before any key or request
      const key = await keys.get(id);
      const request = buildRequest(id, params, key, { baseUrl });
      const answer = await sendAndParse(id, transport, request);
      return { ...answer, costUsd: estimateCostUsd(id, params.tier, answer.usage) };
    },
  });
}

