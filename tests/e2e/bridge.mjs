// Starts the app's own bridge for the end-to-end run: outbound guard first, the same
// security gate, a free 127.0.0.1 port and the given data folder. Never 8080 or 8787.
import '../../apps/web/bridge/no-outbound.mjs';
import { createBridge } from '../../apps/web/bridge/app.mjs';

const dataDir = process.argv[2];
if (!dataDir || /AI-Collector-data[\\/]?$/.test(dataDir)) { console.error('REFUSED: a temporary data folder is required.'); process.exit(3); }
const server = await createBridge({ dataDir });
server.listen(0, '127.0.0.1', () => console.log(`PORT ${server.address().port}`));
