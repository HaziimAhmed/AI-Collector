// Transports: the only things that may touch a network. The hub never imports a
// network module anywhere else. Minimal interface:
//   transport.kind                     'denied' | 'mock' | 'http'
//   transport.request({ method, url, headers, body, timeoutMs }) -> { status, headers, body }
// The default is the DENIED transport, which refuses everything.

import { TransportDenied } from './errors.mjs';

export function createDeniedTransport() {
  return Object.freeze({
    kind: 'denied',
    async request() { throw new TransportDenied(); },
  });
}

// For tests: answers from a function you give it. It never opens a connection.
export function createMockTransport(handler) {
  if (typeof handler !== 'function') throw new TypeError('A mock transport needs a handler function.');
  const calls = [];
  return Object.freeze({
    kind: 'mock',
    calls,
    async request(req) {
      calls.push({ method: req.method, url: req.url });
      return handler(req);
    },
  });
}

const isTransport = (t) => t !== null && typeof t === 'object' && typeof t.request === 'function' && typeof t.kind === 'string';
export function assertTransport(t) {
  if (!isTransport(t)) throw new TypeError('A transport needs a kind and a request() function.');
  return t;
}
