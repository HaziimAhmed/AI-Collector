// Production-like static server for the built app (dist/). No packages needed.
//   node deploy/static-server.mjs [--port 4173] [--host 127.0.0.1] [--dir dist]
// What it does:
//   - serves files from dist/ only; any path that tries to leave it is refused (400)
//   - unknown page paths get index.html, so links into the app work (client routing)
//   - security headers on every answer (CSP with the hash of the one inline script,
//     no framing, no sniffing, no referrer, no camera/mic/location)
//   - HSTS is sent only with --hsts, because it is only right behind a real HTTPS proxy
//   - long caching for hashed files in /assets, no caching for index.html and sw.js
// What it does NOT do: TLS, sign-in, or rate limiting. In production put it behind a
// reverse proxy (deploy/nginx.conf.example) that adds HTTPS. It never binds 8080 or 8787.

import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8',
};
export const RESERVED_PORTS = Object.freeze([8080, 8787]);

/** sha256 hashes of every inline <script> in the page, for the CSP. */
export function inlineScriptHashes(html) {
  const out = [];
  for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    out.push(`'sha256-${createHash('sha256').update(m[1], 'utf8').digest('base64')}'`);
  }
  return out;
}

export function securityHeaders({ scriptHashes = [], bridgeOrigin = 'http://127.0.0.1:8787', hsts = false } = {}) {
  const csp = [
    "default-src 'self'",
    `script-src 'self' ${scriptHashes.join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'", // React sets style attributes; no remote styles
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' ${bridgeOrigin}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  return {
    'Content-Security-Policy': csp,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    ...(hsts ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
  };
}

export function createStaticServer({ dir, bridgeOrigin, hsts = false } = {}) {
  const root = resolve(dir);
  const indexFile = join(root, 'index.html');
  if (!existsSync(indexFile)) throw new Error(`No built app in ${root}. Run "npm run build" first.`);
  const indexHtml = readFileSync(indexFile);
  const headers = securityHeaders({ scriptHashes: inlineScriptHashes(indexHtml.toString('utf8')), bridgeOrigin, hsts });

  return createServer((req, res) => {
    const send = (status, body, extra = {}) => { res.writeHead(status, { ...headers, ...extra }); res.end(req.method === 'HEAD' ? undefined : body); };
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'Method not allowed', { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
    // Look at the path exactly as sent (and decoded) before any URL clean-up hides a "..".
    const raw = String(req.url ?? '/').split('?')[0];
    let decodedRaw;
    try { decodedRaw = decodeURIComponent(raw); } catch { return send(400, 'Bad request', { 'Content-Type': 'text/plain; charset=utf-8' }); }
    if (decodedRaw.split(/[\\/]/).includes('..')) return send(400, 'Bad request', { 'Content-Type': 'text/plain; charset=utf-8' });
    let path;
    try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return send(400, 'Bad request', { 'Content-Type': 'text/plain; charset=utf-8' }); }
    if (path.includes('\0') || path.split(/[\\/]/).includes('..')) return send(400, 'Bad request', { 'Content-Type': 'text/plain; charset=utf-8' });
    const file = normalize(join(root, path));
    if (file !== root && !file.startsWith(root + sep)) return send(400, 'Bad request', { 'Content-Type': 'text/plain; charset=utf-8' });
    let stat = null;
    try { stat = statSync(file); } catch { /* not a file */ }
    if (stat?.isFile()) {
      const name = file.slice(root.length).replace(/\\/g, '/');
      const cache = name.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
      return send(200, readFileSync(file), { 'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': cache });
    }
    // A missing file with an extension is a real 404; a page path gets the app.
    if (extname(path)) return send(404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8' });
    return send(200, indexHtml, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-cache' });
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
  const port = Number(arg('port', process.env.PORT ?? 4173));
  const host = arg('host', process.env.HOST ?? '127.0.0.1');
  if (RESERVED_PORTS.includes(port)) { console.error(`Port ${port} is reserved (8080 is the owner's dev server, 8787 the bridge). Choose another.`); process.exit(1); }
  const server = createStaticServer({ dir: arg('dir', fileURLToPath(new URL('../dist', import.meta.url))), bridgeOrigin: process.env.BRIDGE_ORIGIN, hsts: process.argv.includes('--hsts') });
  server.listen(port, host, () => console.log(`AI-Collector app on http://${host}:${server.address().port}`));
}
