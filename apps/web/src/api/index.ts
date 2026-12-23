// Chooses which implementation of AiCollectorApi the app uses.
//   mock (default): the demo client. Every answer is labelled demo data.
//   http: the local bridge (src/api/bridge/engineApi.ts): engine facts, the owner's
//         saved engine results in the chosen project, engine plans and runs.
// When http is chosen but the engine address is missing or not local, the app
// does NOT fall back to demo data: every call fails with "not connected", so a
// screen can never show demo data while the owner believes the engine is on.

import { ApiError, type AiCollectorApi } from './client';
import { MockApi } from './mock/mockClient';
import { EngineApi } from './bridge/engineApi';

export type ApiMode = 'mock' | 'http';

export function apiMode(): ApiMode {
  return import.meta.env.VITE_API_MODE === 'http' ? 'http' : 'mock';
}

/** Only a bridge on this computer is allowed. */
export const LOCAL_ENGINE_URL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/;

/** Answers every call with "not connected". Used instead of a silent fallback. */
export function disconnectedApi(reason: string): AiCollectorApi {
  const fail = () => Promise.reject(new ApiError(reason, 'not-connected'));
  return new Proxy({} as AiCollectorApi, { get: (_t, prop) => (prop === 'then' || typeof prop === 'symbol' ? undefined : fail) });
}

export function createApi(mode: ApiMode = apiMode(), url: unknown = import.meta.env.VITE_ENGINE_URL): AiCollectorApi {
  if (mode === 'http') {
    if (typeof url === 'string' && LOCAL_ENGINE_URL.test(url)) return new EngineApi(url);
    return disconnectedApi('Engine mode is on, but VITE_ENGINE_URL is missing or not a localhost address. No demo data is shown instead.');
  }
  return new MockApi();
}

export const api: AiCollectorApi = createApi();
export { ApiError } from './client';
export type { AiCollectorApi } from './client';
