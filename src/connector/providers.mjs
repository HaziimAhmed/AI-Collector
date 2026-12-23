// Provider catalogue and live adapter templates (PREPARED, LOCKED).
//
// What this file gives the final activation phase:
//   - one catalogue of providers, their host, how a key is sent, and the models the
//     engine can price (engine/estimate.mjs); a provider with no priced model cannot run
//   - model selection and provider switching through one function, createLiveAdapter()
//   - request building and reply reading for each provider, as pure functions
//   - failure handling: retries for 429 and 5xx with a capped wait, never for 4xx
//
// Why nothing here can reach a provider today (each one alone is enough):
//   1. createConnector() refuses a live adapter while engine/policy.mjs approvedStage < 2
//   2. the outbound allow-list in outbound.mjs is EMPTY
//   3. no key is held: the key store is empty and nothing in this build fills it
//   4. the caller must pass a fetch function; the engine passes none
// Activation is described in DELIVERY/FINAL_GO_LIVE_CHECKLIST.md.

import { IntelError } from '../intel/contract.mjs';
import { PRICES } from '../../engine/estimate.mjs';
import { withRetry } from './retry.mjs';

export const PROVIDERS = Object.freeze({
  anthropic: Object.freeze({
    id: 'anthropic',
    name: 'Anthropic Claude API',
    endpoint: 'https://api.anthropic.com/v1/messages',
    keyHeader: 'x-api-key',
    // engine price name -> provider model id (prices in engine/estimate.mjs, checked 2026-11)
    models: Object.freeze({ haiku: 'claude-haiku-5-5', sonnet: 'claude-sonnet-5-5', opus: 'claude-opus-5-5' }),
    docs: 'https://platform.claude.com/docs/',
  }),
  // Listed so the owner can choose them at activation. They have NO priced model in the
  // engine yet, so they cannot run until their prices are added and checked.
  openai: Object.freeze({ id: 'openai', name: 'OpenAI API', endpoint: 'https://api.openai.com/v1/responses', keyHeader: 'authorization', models: Object.freeze({}), docs: 'https://developers.openai.com/api/docs/' }),
  gemini: Object.freeze({ id: 'gemini', name: 'Gemini API', endpoint: 'https://generativelanguage.googleapis.com/v1beta/models', keyHeader: 'x-goog-api-key', models: Object.freeze({}), docs: 'https://ai.google.dev/gemini-api/docs' }),
});

/** Which providers and models can be chosen. `ready` is false when the engine cannot price it. */
export function catalogue() {
  return Object.values(PROVIDERS).map((p) => ({
    id: p.id, name: p.name, host: new URL(p.endpoint).hostname, docs: p.docs,
    models: Object.keys(p.models).filter((m) => Object.hasOwn(PRICES.models, m)),
    ready: Object.keys(p.models).some((m) => Object.hasOwn(PRICES.models, m)),
  }));
}

// ---------- Anthropic Messages API ----------
export function anthropicRequest({ model, system, prompt, maxTokens }) {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: prompt }] }),
  };
}

export function anthropicReply(json) {
  if (json?.stop_reason === 'refusal') throw new IntelError('The provider declined this request. Nothing was kept.');
  const blocks = Array.isArray(json?.content) ? json.content : [];
  const text = blocks.filter((b) => b?.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n');
  const u = json?.usage ?? {};
  return { text, usage: { inputTokens: u.input_tokens, outputTokens: u.output_tokens }, seen: [] };
}

const BUILDERS = Object.freeze({ anthropic: { request: anthropicRequest, reply: anthropicReply } });

/**
 * A live adapter for one provider and one model. It is a valid adapter, but the connector
 * refuses it until Stage 2, a held key and an allow-listed host all exist.
 * fetchFn must be given by the caller; nothing in this build gives one.
 */
export function createLiveAdapter({ provider, model, fetchFn, retry = {} } = {}) {
  const p = PROVIDERS[provider];
  if (!p) throw new IntelError(`Unknown provider ${String(provider).slice(0, 30)}. Choose one of: ${Object.keys(PROVIDERS).join(', ')}.`);
  if (!Object.hasOwn(p.models, model) || !Object.hasOwn(PRICES.models, model)) {
    throw new IntelError(`${p.name} has no priced model "${String(model).slice(0, 30)}" in the engine. Add and check its price first.`);
  }
  const build = BUILDERS[provider];
  if (!build) throw new IntelError(`${p.name} has no request builder yet.`);
  if (typeof fetchFn !== 'function') throw new IntelError('A live adapter needs a fetch function from the caller. None was given, so nothing can be sent.');
  return Object.freeze({
    id: p.id,
    kind: 'live',
    model,
    endpoint: p.endpoint,
    async complete({ system, prompt, maxTokens, signal, key }) {
      const req = build.request({ model: p.models[model], system, prompt, maxTokens });
      const headers = { ...req.headers, [p.keyHeader]: p.keyHeader === 'authorization' ? `Bearer ${key}` : key };
      const response = await withRetry(() => fetchFn(p.endpoint, { ...req, headers, signal }), { signal, ...retry });
      if (!response.ok) throw new IntelError(`${p.name} answered ${response.status}.`);
      return build.reply(await response.json());
    },
  });
}
