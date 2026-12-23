// Starts an app clone's bridge for the contract tests: outbound guard first, then the
// bridge on a free 127.0.0.1 port with the given data folder. Prints "PORT <n>".
// Usage: node start-bridge.mjs <app folder> <data folder>
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [app, dataDir] = [resolve(process.argv[2]), resolve(process.argv[3])];
await import(pathToFileURL(join(app, 'bridge/no-outbound.mjs')).href);
const { createBridge } = await import(pathToFileURL(join(app, 'bridge/app.mjs')).href);
const server = await createBridge({ dataDir });
server.listen(0, '127.0.0.1', () => console.log(`PORT ${server.address().port}`));
