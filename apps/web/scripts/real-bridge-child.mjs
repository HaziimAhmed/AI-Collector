// A test-only way to start the bridge as its OWN process on a port the test chose.
//   node scripts/real-bridge-child.mjs --data <folder> --port <number>
// It never uses port 8080 or 8787 (the owner's own ports), and the data folder must be given
// (the owner's AI-Collector-data folder is never the default here).
//
// Two optional switches, read from the environment, change ONLY the stand-in (mock) provider,
// and only inside this child process (the engine files on disk are never edited):
//   REAL_SLOW_MS     the stand-in waits this many milliseconds before it answers,
//                    so a test can stop the process while a call is in progress.
//   REAL_MOCK_USAGE  JSON such as {"inputTokens":200000,"outputTokens":0}: the usage the
//                    stand-in reports, so a test can make the real cost higher than the estimate.
// Without these switches the bridge is exactly the one the app uses.

import { registerHooks } from 'node:module';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const value = (name) => { const at = args.indexOf(name); return at >= 0 ? args[at + 1] : undefined; };
const dataDir = value('--data');
const port = Number(value('--port'));
const FORBIDDEN_PORTS = [8080, 8787];

if (!dataDir) { console.error('REFUSED: --data <folder> is required.'); process.exit(3); }
if (!Number.isInteger(port) || port < 1024 || port > 65535 || FORBIDDEN_PORTS.includes(port)) {
  console.error('REFUSED: --port must be a free port from 1024 to 65535, and never 8080 or 8787.');
  process.exit(3);
}
if (/AI-Collector-data[\\/]?$/.test(resolve(dataDir))) { console.error('REFUSED: this is the owner data folder.'); process.exit(3); }

const slowMs = Number(process.env.REAL_SLOW_MS ?? 0);
const usage = process.env.REAL_MOCK_USAGE ? JSON.parse(process.env.REAL_MOCK_USAGE) : null;
if (slowMs > 0 || usage) {
  // Rewrites the text of the stand-in provider in memory only (the file on disk is untouched).
  registerHooks({
    load(url, context, nextLoad) {
      const loaded = nextLoad(url, context);
      if (!url.endsWith('/src/connector/mock-provider.mjs')) return loaded;
      let source = String(loaded.source);
      if (slowMs > 0) source = source.replace('async complete({ prompt, maxTokens }) {', `async complete({ prompt, maxTokens }) { await new Promise((r) => setTimeout(r, ${slowMs}));`);
      if (usage) source = source.replace('usage: usage ??', `usage: ${JSON.stringify(usage)} ??`);
      return { ...loaded, source };
    },
  });
}

await import('../bridge/no-outbound.mjs'); // the outbound guard first, as bridge/server.mjs does
const { createBridge } = await import('../bridge/app.mjs');
const server = await createBridge({ dataDir });
server.on('error', (error) => { console.error(`Bridge error: ${error.message}`); process.exit(1); });
server.listen(port, '127.0.0.1', () => console.log(`READY ${server.address().port} guard=${globalThis.__AIC_BRIDGE_OUTBOUND_GUARD__ === true}`));
