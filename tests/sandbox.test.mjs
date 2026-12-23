// The Windows Sandbox setup, tested on an ordinary computer with invented network
// states. None of this shows how the real sandbox behaves.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sandboxProblems, networkProblems, testConnection, SANDBOX_USER } from '../engine/isolation.mjs';
import { buildSandbox, configuration, setUpMarkers, probe } from '../engine/f4/sandbox.mjs';
import { scan } from '../engine/f4/scan.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const scratch = () => mkdtempSync(path.join(tmpdir(), 'aic-sandbox-'));
const cutOff = () => ({
  adapters: 0,
  routes: [{ to: '127.0.0.0/8', if: 1 }, { to: '::1/128', if: 1 }, { to: '224.0.0.0/4', if: 1 }],
  addresses: [{ ip: '127.0.0.1', if: 1 }, { ip: '::1', if: 1 }],
});
const as = (state) => async () => JSON.stringify(state);
const inside = { user: SANDBOX_USER, test: async () => [] };

test('the sandbox rule passes only when nothing but the loopback exists', async () => {
  assert.deepEqual(sandboxProblems(cutOff()), []);
  assert.deepEqual(await networkProblems(as(cutOff()), 'win32', inside), []);
  for (const change of [
    (s) => { s.adapters = 1; },
    (s) => { s.addresses.push({ ip: '172.20.1.5', if: 7 }); },
    (s) => { s.addresses.push({ ip: 'fe80::1%7', if: 7 }); },
    (s) => { s.routes.push({ to: '0.0.0.0/0', if: 1 }); },
    (s) => { s.routes.push({ to: '::/0', if: 1 }); },
    (s) => { s.routes.push({ to: '172.20.0.0/20', if: 7 }); },
    (s) => { s.routes = []; },
    (s) => { s.addresses = []; },
    (s) => { delete s.adapters; },
    (s) => { s.addresses = [{ ip: '10.0.0.2', if: 1 }]; },
  ]) {
    const state = cutOff();
    change(state);
    assert.notDeepEqual(sandboxProblems(state), [], change.toString());
  }
  for (const read of [async () => 'garbage', async () => { throw new Error('x'); }]) {
    assert.notDeepEqual(await networkProblems(read, 'win32', inside), []);
  }
});

test('an ordinary user never gets the sandbox rule', async () => {
  assert.notDeepEqual(await networkProblems(as(cutOff()), 'win32', { user: 'someone' }), []);
});

test('the test connection must be refused as unreachable, and comes last', async () => {
  const fake = (event, code) => () => {
    const socket = new EventEmitter();
    socket.destroy = () => {};
    socket.setTimeout = (ms, done) => { if (event === 'timeout') setImmediate(done); };
    if (event !== 'timeout') setImmediate(() => socket.emit(event, { code }));
    return socket;
  };
  assert.deepEqual(await testConnection(fake('error', 'ENETUNREACH')), []);
  for (const connect of [fake('connect'), fake('timeout'), fake('error', 'ECONNREFUSED'), fake('error', 'ETIMEDOUT')]) {
    assert.notDeepEqual(await testConnection(connect), []);
  }
  const state = cutOff();
  state.adapters = 1;
  await networkProblems(as(state), 'win32', { user: SANDBOX_USER, test: () => assert.fail('tried to connect') });
});

test('the sandbox file turns networking off and shares only two folders', () => {
  const text = configuration('C:\\x\\in & more', 'C:\\x\\out');
  for (const setting of ['Networking', 'ClipboardRedirection', 'PrinterRedirection', 'AudioInput']) {
    assert.equal(text.split(`<${setting}>Disable</${setting}>`).length, 2, setting);
  }
  assert.equal((text.match(/<MappedFolder>/g) ?? []).length, 2);
  assert.deepEqual([...text.matchAll(/<ReadOnly>(\w+)<\/ReadOnly>/g)].map((m) => m[1]), ['true', 'false']);
  assert.match(text, /in &amp; more/);
});

const walk = (folder) => readdirSync(folder, { recursive: true }).map((f) => f.replaceAll('\\', '/'));

test('only our code and the two programs go into the sandbox', () => {
  const folder = scratch();
  const programs = ['node.exe', 'claude.exe'].map((name) => {
    const file = path.join(folder, name);
    writeFileSync(file, 'stand-in');
    return file;
  });
  const target = path.join(folder, 'box');
  const file = buildSandbox({ root: ROOT, folder: target, programs, mode: 'probe' });
  const files = walk(path.join(target, 'in'));
  for (const f of files) assert.doesNotMatch(f, /(^|\/)(data|memory|\.git|\.claude|\.env|CLAUDE\.md|node_modules)(\/|$)/);
  assert.ok(files.includes('engine/f4/f4.mjs') && files.includes('bin/claude.exe'));
  assert.deepEqual(walk(path.join(target, 'out')), []);
  assert.match(readFileSync(path.join(target, 'in', 'start.cmd'), 'utf8'), /sandbox-probe/);
  assert.ok(existsSync(file));
  const short = buildSandbox({ root: ROOT, folder: path.relative(process.cwd(), path.join(folder, 'short')), programs, mode: 'probe' });
  for (const [, host] of readFileSync(short, 'utf8').matchAll(/<HostFolder>(.*)<\/HostFolder>/g)) assert.ok(path.isAbsolute(host), host);
  const staged = path.join(folder, 'staged');
  buildSandbox({ root: ROOT, folder: staged, programs, mode: 'stage1' });
  const script = readFileSync(path.join(staged, 'in', 'start.cmd'), 'utf8').split('\r\n');
  // The probe comes first, and a failed probe ends the script before Stage 1.
  const at = (text) => script.findIndex((line) => line.includes(text));
  assert.ok(at('f4.mjs sandbox-probe') >= 0);
  assert.equal(at('if errorlevel 1 goto :eof'), at('f4.mjs sandbox-probe') + 1);
  assert.equal(at('f4.mjs sandbox-stage1'), at('if errorlevel 1 goto :eof') + 1);
  assert.doesNotMatch(readFileSync(path.join(target, 'in', 'start.cmd'), 'utf8'), /sandbox-stage1/);
  writeFileSync(path.join(target, 'out', 'evidence.json'), '{}');
  assert.throws(() => buildSandbox({ root: ROOT, folder: target, programs, mode: 'stage1' }), /earlier run/);
  assert.throws(() => buildSandbox({ root: ROOT, folder: target, programs, mode: 'stage2' }), /probe or stage1/);
  rmSync(folder, { recursive: true, force: true });
});

test('markers and the probe work only inside the sandbox', async () => {
  const folder = scratch();
  const home = path.join(folder, 'home');
  const runs = path.join(folder, 'runs');
  assert.throws(() => setUpMarkers(home, runs, 'someone'), /only inside/);
  await assert.rejects(probe(folder, { user: 'someone' }), /only inside/);
  assert.deepEqual(readdirSync(folder), []);

  setUpMarkers(home, runs, SANDBOX_USER);
  const written = walk(folder).filter((f) => /\.(md|json)$/.test(f));
  assert.equal(written.length, 4);
  for (const f of written) assert.ok(scan(readFileSync(path.join(folder, f), 'utf8')).includes('planted marker'), f);
  assert.throws(() => setUpMarkers(home, runs, SANDBOX_USER)); // never overwrites

  const report = await probe(folder, { user: SANDBOX_USER, read: async () => { throw new Error('no module'); } });
  assert.notDeepEqual(report.problems, []);
  assert.match(readFileSync(path.join(folder, 'probe.json'), 'utf8'), /no module/);
  rmSync(folder, { recursive: true, force: true });
});
