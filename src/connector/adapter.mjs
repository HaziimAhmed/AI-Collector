// The provider adapter interface. An adapter is the only provider-specific part of
// the AI Connector; everything else (approval, limits, masking) is shared, so a new
// provider cannot skip a check.
//
//   {
//     id:       'mock'                      short name, letters/digits/dash
//     kind:     'mock' | 'live'             'live' stays impossible while Stage 2 is locked
//     model:    'sonnet'                    a model name priced in engine/estimate.mjs
//     endpoint: null | 'https://host/...'  null for the mock; a live adapter names its host
//     complete: async ({ system, prompt, maxTokens, signal, key })
//                 -> { text, usage: { inputTokens, outputTokens }, seen?: [url] }
//   }

import { IntelError } from '../intel/contract.mjs';
import { priceOf } from '../../engine/estimate.mjs';

export const ADAPTER_KINDS = Object.freeze(['mock', 'live']);

export function assertAdapter(adapter) {
  const bad = (why) => { throw new IntelError(`Not a valid provider adapter: ${why}.`); };
  if (adapter === null || typeof adapter !== 'object') bad('it is not an object');
  if (typeof adapter.id !== 'string' || !/^[a-z0-9-]{1,30}$/.test(adapter.id)) bad('id must be 1-30 letters, digits or dashes');
  if (!ADAPTER_KINDS.includes(adapter.kind)) bad('kind must be mock or live');
  try { priceOf(adapter.model); } catch { bad('model has no known price'); }
  if (adapter.kind === 'mock' && adapter.endpoint !== null) bad('a mock adapter must have no endpoint');
  if (adapter.kind === 'live' && !(typeof adapter.endpoint === 'string' && /^https:\/\/[a-z0-9.-]+(\/|$)/i.test(adapter.endpoint))) bad('a live adapter needs an https endpoint');
  if (typeof adapter.complete !== 'function') bad('complete() is missing');
  return adapter;
}
