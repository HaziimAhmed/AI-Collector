import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';

// Screen waits (findBy…) without their own limit wait up to 15 s, not 1 s: on a busy computer the
// first render of a lazily loaded page can take several seconds. A passing wait ends as soon as the element appears.
configure({ asyncUtilTimeout: 15000 });

// jsdom lacks these browser features; the app and Recharts use them.
if (!window.matchMedia) {
  window.matchMedia = (query: string) => ({
    matches: false, media: query, onchange: null,
    addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  }) as MediaQueryList;
}
class ResizeObserverStub { observe() {} unobserve() {} disconnect() {} }
(globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver ??= ResizeObserverStub;

// UI tests never reach a real network address. The screens poll the local
// engine bridge; here that call fails as "not running" unless a test stubs
// fetch itself (vi.stubGlobal). Real bridge tests use node:http directly.
globalThis.fetch = (() => Promise.reject(new TypeError('network disabled in tests'))) as typeof fetch;
