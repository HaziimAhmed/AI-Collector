// Outbound guard for the bridge process. Load it FIRST (node --import, or the
// first import of server.mjs). After it runs, this process cannot:
//   open an outgoing connection, look up a name, send a datagram, start a
//   program or worker, or use fetch / http(s).request / tls.connect.
// It can still ACCEPT connections on the port it listens on (that is how the
// bridge answers the app); accepted sockets never call connect().
//
// Modelled on the engine's own tests/no-network.mjs. Nothing here is undone later.

import net from 'node:net';
import tls from 'node:tls';
import dns from 'node:dns';
import dnsPromises from 'node:dns/promises';
import dgram from 'node:dgram';
import http from 'node:http';
import https from 'node:https';
import childProcess from 'node:child_process';
import workerThreads from 'node:worker_threads';
import { syncBuiltinESMExports } from 'node:module';

const blocked = (what) => function blockedCall() {
  throw new Error(`BLOCKED by the bridge outbound guard: ${what}`);
};

net.Socket.prototype.connect = blocked('outgoing connection');
net.connect = blocked('outgoing connection');
net.createConnection = blocked('outgoing connection');
tls.connect = blocked('outgoing TLS connection');
for (const name of ['lookup', 'lookupService', 'resolve', 'resolve4', 'resolve6', 'resolveAny', 'resolveCname', 'resolveMx', 'resolveNs', 'resolveSrv', 'resolveTxt', 'reverse']) {
  if (typeof dnsPromises[name] === 'function') dnsPromises[name] = blocked('name lookup');
}
for (const name of ['lookupService', 'resolve', 'resolve4', 'resolve6', 'resolveAny', 'resolveCname', 'resolveMx', 'resolveNs', 'resolveSrv', 'resolveTxt', 'reverse']) {
  if (typeof dns[name] === 'function') dns[name] = blocked('name lookup');
}
// listen('127.0.0.1') calls dns.lookup internally. Only that exact IP literal is
// answered (no network is used for it); every other lookup is blocked.
const originalLookup = dns.lookup;
dns.lookup = function guardedLookup(hostname, ...rest) {
  if (hostname === '127.0.0.1') return originalLookup.call(dns, hostname, ...rest);
  throw new Error('BLOCKED by the bridge outbound guard: name lookup');
};
dgram.createSocket = blocked('datagram socket');
http.request = blocked('outgoing http request');
http.get = blocked('outgoing http request');
https.request = blocked('outgoing https request');
https.get = blocked('outgoing https request');
for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
  childProcess[name] = blocked('program start');
}
workerThreads.Worker = class BlockedWorker { constructor() { throw new Error('BLOCKED by the bridge outbound guard: worker thread'); } };
globalThis.fetch = blocked('fetch');
if ('WebSocket' in globalThis) globalThis.WebSocket = class BlockedWebSocket { constructor() { throw new Error('BLOCKED by the bridge outbound guard: WebSocket'); } };
if ('EventSource' in globalThis) globalThis.EventSource = class BlockedEventSource { constructor() { throw new Error('BLOCKED by the bridge outbound guard: EventSource'); } };
syncBuiltinESMExports();

globalThis.__AIC_BRIDGE_OUTBOUND_GUARD__ = true;
