// Launch check: reports, in plain words, when a port the app needs is already taken.
//
//   node scripts/launch-check.mjs
//
// The app needs two ports on this computer:
//   8080  the web page (Vite, "npm run dev"). If it is taken, Vite stops with "Port 8080 is in use"
//         (strictPort). It must not run elsewhere: the bridge only accepts http://localhost:8080.
//   8787  the bridge (the engine connection). If it is taken, "npm run bridge" stops.
// This check only tries to listen for a moment and closes again. It sends nothing anywhere.
//
// Exit code 0 = both free, 1 = at least one is taken.
// AIC_LAUNCH_PORTS="1234:page,5678:bridge" replaces the ports (used by the tests).

import net from 'node:net';
import { fileURLToPath } from 'node:url';

export const DEFAULT_PORTS = Object.freeze([
  { port: 8080, name: 'the app page', hosts: ['127.0.0.1', '::1'], fix: 'Close the other program or window that uses port 8080 (often an older copy of this app), then start again.' },
  { port: 8787, name: 'the engine bridge', hosts: ['127.0.0.1'], fix: 'Another bridge is probably running already. Close it first (Ctrl+C in its window), then start again.' },
]);

/** true = free, false = taken. An address this computer does not have (no IPv6) counts as free. */
export function tryListen(port, host) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', (error) => resolve(error.code === 'EADDRINUSE' || error.code === 'EACCES' ? false : true));
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen({ port, host, exclusive: true });
  });
}

export async function checkPorts(ports = DEFAULT_PORTS) {
  const out = [];
  for (const p of ports) {
    const results = await Promise.all(p.hosts.map((h) => tryListen(p.port, h)));
    out.push({ ...p, free: results.every(Boolean) });
  }
  return out;
}

export function describe(results) {
  const lines = [];
  for (const r of results) {
    lines.push(r.free ? `OK     port ${r.port} is free for ${r.name}.` : `TAKEN  port ${r.port} is already in use, so ${r.name} cannot start there. ${r.fix ?? ''}`.trim());
  }
  lines.push(results.every((r) => r.free) ? 'READY: both ports are free.' : 'NOT READY: free the ports marked TAKEN, then run this check again.');
  return lines;
}

function portsFromEnv(value) {
  if (!value) return DEFAULT_PORTS;
  return value.split(',').map((part) => {
    const [port, name] = part.split(':');
    return { port: Number(port), name: name || `port ${port}`, hosts: ['127.0.0.1'] };
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const results = await checkPorts(portsFromEnv(process.env.AIC_LAUNCH_PORTS));
  for (const line of describe(results)) console.log(line);
  process.exit(results.every((r) => r.free) ? 0 : 1);
}
