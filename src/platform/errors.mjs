// Errors for the platform. Every PlatformError has a short `code` (for programs) and a
// `message` in plain English (safe to show to the owner: no secrets, no file paths).

import { StoreError } from '../store/store.mjs';

export class PlatformError extends Error {
  constructor(code, message, details = undefined) {
    super(message);
    this.name = 'PlatformError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export const invalid = (message) => new PlatformError('invalid_input', message);
export const notFound = (what) => new PlatformError('not_found', `${what} was not found.`);
export const refused = (code, message) => new PlatformError(code, message);

// Turns any error into one that is safe to show. Unknown errors never leak their text.
export function toSafeError(error) {
  if (error instanceof PlatformError) return error;
  if (error instanceof StoreError) return new PlatformError('store_error', error.message);
  return new PlatformError('internal', 'Something went wrong. Nothing was changed.');
}

// Runs a store call and reports store problems as PlatformError.
export function guarded(fn) {
  try { return fn(); } catch (error) { throw toSafeError(error); }
}
