// Starts the AI-Collector bridge:   npm run bridge
// The owner's project store is AI-Collector-data/collector.db, next to the repository folder (outside it).
// --data <folder> uses another folder (tests use a temporary one).
// Listens on 127.0.0.1:8787 only (this computer). Routes: see app.mjs and analyze.mjs.
// The outbound guard is imported FIRST, before any engine code is loaded.

import './no-outbound.mjs';
import { createBridge } from './app.mjs';
import { EngineMissingError } from './engine-access.mjs';
import { DEFAULT_DATA_DIR } from './store-routes.mjs';

export const HOST = '127.0.0.1';
export const PORT = 8787;

const at = process.argv.indexOf('--data');
const dataDir = at > 0 && process.argv[at + 1] ? process.argv[at + 1] : DEFAULT_DATA_DIR;

try {
  const server = await createBridge({ dataDir });
  server.on('error', (error) => {
    console.error(error.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Is the bridge already running?` : `Bridge error: ${error.message}`);
    process.exit(1);
  });
  server.listen(PORT, HOST, () => {
    console.log(`AI-Collector bridge (Step 3D) listening on http://${HOST}:${PORT}`);
    console.log('It offers engine facts, checkers and offline analyzers (see bridge/README.md) to http://localhost:8080 only. Nothing is live. Press Ctrl+C to stop it.');
  });
} catch (error) {
  console.error(error instanceof EngineMissingError ? `${error.message}. The bridge cannot start.` : `The bridge cannot start: ${error.message}`);
  process.exit(2);
}
