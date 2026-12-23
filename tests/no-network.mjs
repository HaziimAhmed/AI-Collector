// Loaded before a Stage 0 tool in tests. Any attempt to open a connection, look
// up a name or start a program is reported and refused.

import net from 'node:net';
import dns from 'node:dns';
import dgram from 'node:dgram';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

const block = (what) => function blocked() {
  process.stderr.write(`BLOCKED: ${what}\n`);
  throw new Error(`BLOCKED: ${what}`);
};

net.Socket.prototype.connect = block('connection');
dns.lookup = block('name lookup');
dns.promises.lookup = block('name lookup');
dgram.createSocket = block('datagram');
for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
  childProcess[name] = block('program start');
}
globalThis.fetch = block('fetch');
syncBuiltinESMExports();
