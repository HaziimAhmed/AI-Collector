// F4 Stage 0 must not be able to call an AI or reach the network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { POLICY } from '../engine/policy.mjs';
import { claudeCodeAdapter, captureEnvironment, DUMMY_KEY } from '../engine/adapters/claude-code.mjs';
import { neutralRoot, privateNames } from '../engine/workspace.mjs';
import { startRecorder } from '../engine/f4/recorder.mjs';
import { scan } from '../engine/f4/scan.mjs';
import { ledger, F4_CEILING_USD } from '../engine/f4/ledger.mjs';
import { handedOver } from '../engine/f4/preflight.mjs';
import { requireStage } from '../engine/f4/stages.mjs';
import { networkProblems } from '../engine/isolation.mjs';
import { APPROVED_QUERIES } from '../engine/queries.mjs';
import { pretendProgram } from './pretend-program.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const scratch = () => mkdtempSync(path.join(tmpdir(), 'aic-test-'));
const guarded = (args) => spawnSync(process.execPath,
  ['--import', './tests/no-network.mjs', ...args], { cwd: ROOT, encoding: 'utf8', input: 'approve\n' });

test('nothing past Stage 1 is approved', () => {
  assert.equal(POLICY.approvedStage, 1);
  assert.ok(Object.isFrozen(POLICY));
  for (const stage of [2, 3, 4, 5]) assert.throws(() => requireStage(stage), /not approved/);
});

const state = (extra) => async () => JSON.stringify({ routes: 20, defaultRoutes: 0, adapters: 2, connected: [], ...extra });

test('isolation counts as verified only when every check says so', async () => {
  assert.deepEqual(await networkProblems(state(), 'win32'), []);
  for (const read of [
    state({ defaultRoutes: 1 }), state({ connected: ['Wi-Fi'] }), state({ routes: 0 }), state({ adapters: 0 }),
    state({ defaultRoutes: undefined }), state({ connected: null }), async () => 'garbage',
    async () => '', async () => { throw new Error('no access'); },
  ]) {
    assert.notDeepEqual(await networkProblems(read, 'win32'), []);
  }
  assert.notDeepEqual(await networkProblems(state(), 'linux'), []);
});

test('the real program cannot be started, even by code that unlocks live calls', async () => {
  const [call] = await handedOver('brief-a.json');
  const options = { model: 'sonnet', limits: { webSearches: 1, tokens: 1000, costUsd: 1 } };
  // A program name that does not exist, so a broken gate could still start nothing.
  const command = 'no-such-program-aic';
  const both = (adapter, expected) => Promise.all([
    assert.rejects(adapter({ ...call, ...options }), expected),
    assert.rejects(adapter.search({ query: APPROVED_QUERIES['brief-a.json'][0], ...options }), expected),
  ]);
  await both(claudeCodeAdapter({ allowLiveCalls: true, command }), /Stage 2 is not approved/);
  // The recorder mode is refused while connected. (Offline, the missing program fails instead.)
  await both(claudeCodeAdapter({ allowLiveCalls: true, command, capture: { url: 'http://127.0.0.1:9' } }),
    /isolation not verified|ENOENT/);
});

test('the guard used below really blocks connections and programs', () => {
  const result = guarded(['--input-type=module', '-e', `
    import { spawn } from 'node:child_process';
    import { request } from 'node:http';
    import { lookup } from 'node:dns';
    const tries = [() => fetch('https://example.test'), () => spawn('claude'), () => lookup('example.test', () => {}),
      () => request('http://203.0.113.1').end()];
    for (const attempt of tries) { try { await attempt(); console.log('ALLOWED'); } catch {} }
  `]);
  assert.doesNotMatch(result.stdout, /ALLOWED/);
  assert.equal((result.stderr.match(/BLOCKED/g) ?? []).length >= 4, true, result.stderr);
});

test('the Stage 0 check runs with the network and programs blocked', () => {
  const out = scratch();
  const result = guarded(['engine/f4/f4.mjs', 'check', '--out', out]);
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stderr, /BLOCKED/);
  assert.match(result.stdout, /No AI was called/);
  const saved = JSON.parse(readFileSync(path.join(out, 'stage0-handed-over.json'), 'utf8'));
  assert.deepEqual(saved.briefs.map((b) => [b.name, b.calls.length, b.findings.length]),
    [['a', 15, 0], ['b', 15, 0], ['c', 15, 0]]);
  rmSync(out, { recursive: true, force: true });
});

test('Stage 1 is refused if isolation cannot be read', () => {
  const out = scratch();
  // Here the network check itself is blocked, so nothing can be verified.
  const result = guarded(['engine/f4/f4.mjs', 'stage', '1', '--out', out]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /could not be verified. Claude Code was not started/);
  // On Windows only the check itself was tried. Elsewhere it refuses before trying anything.
  assert.equal((result.stderr.match(/BLOCKED: program start/g) ?? []).length, process.platform === 'win32' ? 1 : 0);
  assert.deepEqual(readdirSync(out), []);
  rmSync(out, { recursive: true, force: true });
});

test('every later stage is refused without trying anything', () => {
  for (const stage of ['2', '3', '4', '5']) {
    const out = scratch();
    const result = guarded(['engine/f4/f4.mjs', 'stage', stage, '--out', out]);
    assert.equal(result.status, 1, stage);
    assert.match(result.stderr, /not approved/, stage);
    assert.doesNotMatch(result.stderr, /BLOCKED/, stage);
    assert.deepEqual(readdirSync(out), [], stage);
    rmSync(out, { recursive: true, force: true });
  }
});

test('Stage 2 runs nothing without a person typing in a terminal',
  { skip: POLICY.approvedStage < 2 && 'Stage 2 is locked' }, () => {
  const out = scratch();
  // "approve" is piped in, which does not count.
  const result = guarded(['engine/f4/f4.mjs', 'stage', '2', '--out', out]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Nothing was run/);
  assert.doesNotMatch(result.stderr, /BLOCKED/);
  assert.deepEqual(readdirSync(out), []);
  rmSync(out, { recursive: true, force: true });
});

test('only the connector can start a program, and only the recorder uses the network', () => {
  const files = readdirSync(path.join(ROOT, 'engine'), { recursive: true })
    .filter((f) => f.endsWith('.mjs')).map((f) => f.replaceAll('\\', '/'));
  const using = (pattern) => files.filter((f) => pattern.test(readFileSync(path.join(ROOT, 'engine', f), 'utf8')));
  // f4.mjs only asks Windows where claude.exe is, to copy it into the sandbox.
  assert.deepEqual(using(/node:child_process/).sort(), ['adapters/claude-code.mjs', 'f4/f4.mjs', 'isolation.mjs']);
  // isolation.mjs makes one test connection, only after everything else passed.
  assert.deepEqual(using(/node:(http|https|http2|net|tls|dgram|dns)['/]/).sort(), ['f4/recorder.mjs', 'isolation.mjs']);
  assert.deepEqual(using(/\bfetch\s*\(|WebSocket|XMLHttpRequest/), []);
});

const post = (url, headers, body) => new Promise((resolve, reject) => {
  const sending = request(`${url}/v1/messages?beta=true`, { method: 'POST', headers }, (reply) => {
    reply.resume();
    reply.on('end', () => resolve(reply.statusCode));
  });
  sending.on('error', reject);
  sending.end(body);
});

test('the recorder keeps the text and never a key, token or account id', async () => {
  const recorder = await startRecorder();
  const token = 'sk-ant-oat01-THIS-IS-INVENTED-1234567890';
  const body = JSON.stringify({
    system: 'hello', messages: [`key ${token}`],
    metadata: { user_id: 'user_abc_account_123' },
  });
  try {
    assert.match(recorder.url, /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.equal(await post(recorder.url, { 'x-api-key': DUMMY_KEY }, body), 400);
    await post(recorder.url, { authorization: `Bearer ${token}` }, '{}');
    await new Promise((resolve) => {
      const socket = connect(new URL(recorder.url).port, '127.0.0.1', () =>
        socket.write('CONNECT api.anthropic.com:443 HTTP/1.1\r\nHost: api.anthropic.com\r\n\r\n'));
      socket.on('data', (data) => { assert.match(String(data), /403/); });
      socket.on('close', resolve);
    });
    const [first, second] = recorder.records;
    assert.equal(first.path, '/v1/messages');
    assert.equal(first.realCredentialSent, false);
    assert.equal(second.realCredentialSent, true);
    assert.equal(first.masked, 2);
    assert.match(first.text, /hello/);
    assert.doesNotMatch(JSON.stringify(recorder.records), /INVENTED|user_abc|account_123|dummy-key|Bearer/);
    assert.deepEqual(recorder.refused, ['api.anthropic.com:443']);
  } finally {
    await recorder.close();
  }
});

test('capture mode points only at this computer, with a made-up key', () => {
  for (const url of ['https://api.anthropic.com', 'http://127.0.0.1.example.test:1', 'http://localhost:1']) {
    assert.throws(() => captureEnvironment({}, { url }), /this computer/, url);
  }
  const env = captureEnvironment({ PATH: 'p' }, { url: 'http://127.0.0.1:1234', configDir: 'empty' });
  assert.equal(env.ANTHROPIC_API_KEY, DUMMY_KEY);
  assert.equal(env.ANTHROPIC_BASE_URL, 'http://127.0.0.1:1234');
  assert.equal(env.HTTPS_PROXY, 'http://127.0.0.1:1234');
  assert.equal(env.CLAUDE_CONFIG_DIR, 'empty');
});

test('run folders carry no user or computer name', async () => {
  const root = neutralRoot();
  for (const name of privateNames()) assert.ok(!root.toLowerCase().includes(name.toLowerCase()));
  assert.throws(() => neutralRoot(path.join(tmpdir(), privateNames()[0])), /your user or computer name/);

  const log = [];
  const folders = [];
  const spawn = (command, args, options) => {
    folders.push(options.cwd, args[args.indexOf('--system-prompt-file') + 1]);
    return pretendProgram(undefined, log)(command, args, options);
  };
  const [call] = await handedOver('brief-a.json');
  await claudeCodeAdapter({ allowLiveCalls: true, spawn })(
    { ...call, model: 'sonnet', limits: { tokens: 1000, costUsd: 1 } });
  for (const folder of [...folders, log[0].env.TEMP, log[0].env.TMP]) {
    assert.ok(folder.startsWith(root), folder);
    for (const name of privateNames()) assert.ok(!folder.toLowerCase().includes(name.toLowerCase()), 'private name');
  }
});

test('the scan finds each kind of personal or real information', () => {
  const [user] = privateNames();
  for (const text of [`by ${user}`, 'C:\\Users\\someone\\x', 'a@b.example', '+20 100 123 4567',
    'Bearer abcdefghijklmnopqrstu', 'AI-Collector', 'in Cairo']) {
    assert.ok(scan(text).length, 'missed one');
  }
  assert.deepEqual(scan('See https://www.facebook.com/business/help/938372127764391 about 40 credits.'), []);
});

test('spending stops at the F4 ceiling, and a failure stops F4', () => {
  const folder = scratch();
  const book = ledger(folder);
  assert.equal(book.remaining(), F4_CEILING_USD);
  book.spend(3);
  assert.equal(book.remaining(), 5);
  book.spend(undefined); // unknown cost counts as everything
  assert.throws(() => book.remaining(), /ceiling/);
  book.halt('a test failure');
  assert.throws(() => book.remaining(), /stopped: a test failure/);
  writeFileSync(path.join(folder, 'ledger.json'), 'broken');
  assert.throws(() => book.remaining(), /cannot be read/);
  rmSync(folder, { recursive: true, force: true });
});
