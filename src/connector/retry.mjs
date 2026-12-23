// Failure and rate-limit handling for live adapters (PREPARED, used only once Stage 2 opens).
//   - 429 (too many requests) and 5xx: try again, at most `attempts` times in all, waiting
//     longer each time (and at least what the provider's retry-after asks, up to maxWaitMs)
//   - any other answer, including 4xx: returned at once (a bad request does not get better)
//   - a network error: tried again like a 5xx
//   - an aborted call (time limit): never tried again
// A rate limiter keeps calls under a per-minute number on this side, before any provider says no.

export const RETRYABLE = (status) => status === 429 || (status >= 500 && status <= 599);
const realSleep = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener?.('abort', () => { clearTimeout(t); reject(new Error('aborted')); }, { once: true });
});

export function waitFor(attempt, retryAfter, { baseMs = 500, maxWaitMs = 8000 } = {}) {
  const asked = Number(retryAfter);
  const backoff = baseMs * 2 ** (attempt - 1);
  return Math.min(maxWaitMs, Math.max(backoff, Number.isFinite(asked) && asked > 0 ? asked * 1000 : 0));
}

export async function withRetry(call, { attempts = 3, baseMs = 500, maxWaitMs = 8000, sleep = realSleep, signal } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (signal?.aborted) throw new Error('aborted');
    let response;
    try {
      response = await call();
    } catch (error) {
      if (signal?.aborted || error?.name === 'AbortError') throw error;
      lastError = error;
      if (attempt === attempts) throw error;
      await sleep(waitFor(attempt, null, { baseMs, maxWaitMs }), signal);
      continue;
    }
    if (!RETRYABLE(response.status) || attempt === attempts) return response;
    await sleep(waitFor(attempt, response.headers?.get?.('retry-after'), { baseMs, maxWaitMs }), signal);
  }
  throw lastError ?? new Error('No attempt was made.');
}

/** At most `perMinute` calls in any 60 seconds on this side. take() says yes or no; it never waits. */
export function createRateLimiter({ perMinute = 20, now = () => Date.now() } = {}) {
  if (!Number.isInteger(perMinute) || perMinute < 1) throw new Error('perMinute must be a whole number of at least 1.');
  const times = [];
  return Object.freeze({
    take() {
      const t = now();
      while (times.length && t - times[0] >= 60_000) times.shift();
      if (times.length >= perMinute) return { ok: false, retryInMs: 60_000 - (t - times[0]) };
      times.push(t);
      return { ok: true, retryInMs: 0 };
    },
    used: () => times.length,
  });
}
