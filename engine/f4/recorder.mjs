// A recorder on this computer. It stands where Anthropic would be, keeps the text
// of each request and refuses it. Header values are never kept, and it sends
// nothing anywhere.

import { createServer } from 'node:http';
import { SECRET } from './scan.mjs';
import { DUMMY_KEY } from '../adapters/claude-code.mjs';

const MAX_BYTES = 2_000_000;
const MAX_RECORDS = 20;

// Hides anything that looks like a credential or an account identifier, and says
// how often it had to.
export function mask(body) {
  let masked = 0;
  const hide = () => { masked += 1; return '[masked]'; };
  const text = body
    .replace(SECRET, hide)
    .replace(/("(?:user_id|account_uuid|device_id|session_id|api_key|access_token|refresh_token)\\?"\s*:\s*\\?")([^"\\]+)/g,
      (all, key) => key + hide());
  return { text, masked };
}

export async function startRecorder() {
  const records = [];
  const refused = []; // other places the program tried to reach
  const server = createServer((request, response) => {
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => { size += chunk.length; if (size <= MAX_BYTES) chunks.push(chunk); });
    request.on('end', () => {
      // Only whether a sign-in was sent, and whether it is the made-up key.
      const sent = [request.headers['x-api-key'], request.headers.authorization].filter(Boolean);
      if (records.length < MAX_RECORDS) {
        records.push({
          method: request.method,
          path: request.url.split('?')[0],
          headerNames: Object.keys(request.headers).sort(),
          realCredentialSent: sent.some((value) => !String(value).endsWith(DUMMY_KEY)),
          truncated: size > MAX_BYTES,
          ...mask(Buffer.concat(chunks).toString('utf8')),
        });
      }
      response.writeHead(400, { 'content-type': 'application/json' });
      response.end('{"type":"error","error":{"type":"invalid_request_error","message":"recorded, not sent"}}');
    });
  });
  server.on('connect', (request, socket) => {
    if (refused.length < MAX_RECORDS) refused.push(String(request.url));
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    records,
    refused,
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }),
  };
}
