// A real HTTP transport. It is NOT used by default and the hub never builds one:
// a caller must create it and hand it in. It refuses every host that is not on
// the allow-list it was created with (an empty list refuses everything), limits
// the time and the size of the answer, and follows no redirects.

import http from 'node:http';
import https from 'node:https';
import { TransportDenied, HubError } from './errors.mjs';

export const MAX_RESPONSE_BYTES = 1_000_000;

export function createHttpTransport({ allowedHosts = [], maxBytes = MAX_RESPONSE_BYTES } = {}) {
  const allowed = new Set(allowedHosts.map((h) => String(h).toLowerCase()));
  return Object.freeze({
    kind: 'http',
    request({ method = 'POST', url, headers = {}, body, timeoutMs = 30_000 } = {}) {
      return new Promise((resolve, reject) => {
        let u;
        try { u = new URL(url); } catch { reject(new HubError('The address is not valid.', 'BAD_URL')); return; }
        if (!['http:', 'https:'].includes(u.protocol)) { reject(new TransportDenied('Only http and https addresses are allowed.')); return; }
        if (!allowed.has(u.hostname.toLowerCase())) { reject(new TransportDenied(`The host ${u.hostname} is not on this transport's allow-list.`)); return; }
        const lib = u.protocol === 'https:' ? https : http;
        const req = lib.request(u, { method, headers, timeout: timeoutMs }, (res) => {
          const chunks = [];
          let size = 0;
          res.on('data', (c) => {
            size += c.length;
            if (size > maxBytes) { req.destroy(new HubError('The answer was too large.', 'TOO_LARGE')); return; }
            chunks.push(c);
          });
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
          res.on('error', reject);
        });
        req.on('timeout', () => req.destroy(new HubError('The request timed out.', 'TIMEOUT')));
        req.on('error', reject);
        if (body !== undefined) req.write(body);
        req.end();
      });
    },
  });
}
