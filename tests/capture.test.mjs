// Stage 1 must keep its evidence when it stops. A pretend program stands in for
// Claude Code: it sends one request to the recorder on this computer, then
// behaves as each test says. Nothing is started and nothing leaves the computer.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { claudeCodeAdapter, DUMMY_KEY } from '../engine/adapters/claude-code.mjs';
import { captureStage } from '../engine/f4/stages.mjs';
import { ledger } from '../engine/f4/ledger.mjs';

const post = (url, key, body) => new Promise((resolve) => {
  const sending = request(`${url}/v1/messages`, { method: 'POST', headers: { 'x-api-key': key } },
    (reply) => { reply.resume(); reply.on('end', resolve); });
  sending.end(body);
});

// "behave(number, tools)" returns the lines the program prints.
function program(behave, { key = DUMMY_KEY, started = [] } = {}) {
  return (command, args, options) => {
    const tools = args[args.indexOf('--tools') + 1].split(',').filter(Boolean);
    started.push(tools);
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.kill = () => {};
    child.stdin = {
      async end() {
        await post(options.env.ANTHROPIC_BASE_URL, key, `{"call":${started.length}}`);
        child.stdout.on('end', () => child.emit('close', 0));
        child.stdout.end(behave(started.length, tools).map((e) => JSON.stringify(e)).join('\n'));
      },
    };
    return child;
  };
}

const privacy = { name: 'cc-plugin-privacy', path: 'builtin', source: 'cc-plugin-privacy@builtin' };
const init = (tools, extra = {}) => ({ type: 'system', subtype: 'init', tools, mcp_servers: [],
  plugins: [privacy], ...extra });
const refusedByRecorder = { type: 'result', is_error: true };
const normal = (number, tools) => [init(tools), refusedByRecorder];

async function stage1(behave, { key, network = async () => [], check } = {}) {
  const folder = mkdtempSync(path.join(tmpdir(), 'aic-capture-'));
  const started = [];
  try {
    const returned = await captureStage(folder, {
      network,
      makeAdapter: (options) => claudeCodeAdapter({ ...options, spawn: program(behave, { key, started }) }),
    });
    const saved = JSON.parse(readFileSync(path.join(folder, 'stage1-captured.json'), 'utf8'));
    assert.deepEqual(saved, returned);
    check?.(folder);
    return { saved, started };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const texts = (saved) => saved.results.flatMap((r) => r.requests.map((q) => q.text));

test('a normal run saves all four requests', async () => {
  const { saved } = await stage1(normal);
  assert.equal(saved.complete, true);
  assert.equal(saved.failure, '');
  assert.equal(saved.isolatedAfter, true);
  assert.equal(texts(saved).length, 4);
});

test('a failed start-up check keeps the request and the reason, and stops', async () => {
  for (const [extra, reason] of [
    [{ tools: ['Read'] }, /tool Read/],
    [{ plugins: [{ name: 'x' }] }, /a plugin/],
    [{ mcp_servers: [{ name: 'mail' }] }, /a connected service/],
    [{ memory_paths: { auto: 'x' } }, /saved memory/],
  ]) {
    const { saved, started } = await stage1((n, tools) => [init(tools, extra), refusedByRecorder]);
    assert.match(saved.failure, reason);
    assert.match(saved.results[0].errors[0], reason);
    assert.deepEqual(texts(saved), ['{"call":1}']);
    assert.equal(saved.complete, false);
    assert.equal(started.length, 1); // no further call was made
  }
});

test('a program that gives no start-up report still leaves a record', async () => {
  const { saved } = await stage1(() => []);
  assert.match(saved.failure, /no start-up report/);
  assert.deepEqual(texts(saved), ['{"call":1}']);
});

test('a failure at a later call keeps everything recorded before it', async () => {
  const { saved, started } = await stage1((n, tools) => (n === 3 ? [] : normal(n, tools)));
  assert.match(saved.failure, /agent call: .*no start-up report/);
  assert.deepEqual(texts(saved), ['{"call":1}', '{"call":2}', '{"call":3}']);
  assert.equal(started.length, 3);
});

test('a real sign-in stops F4 and is recorded without the value', async () => {
  const token = 'sk-ant-oat01-INVENTED-TOKEN-1234567890';
  const { saved } = await stage1(normal, {
    key: token,
    check: (folder) => assert.match(ledger(folder).read().halted, /real sign-in/),
  });
  assert.match(saved.failure, /real sign-in/);
  assert.equal(saved.results[0].requests[0].realCredentialSent, true);
  assert.doesNotMatch(JSON.stringify(saved), /INVENTED/);
});

test('a network that comes back is saved as the failure reason', async () => {
  let checks = 0;
  const network = async () => ((checks += 1) > 1 ? ['a route to the internet exists'] : []);
  const { saved } = await stage1(normal, { network });
  assert.equal(saved.isolatedAfter, false);
  assert.equal(saved.complete, false);
  assert.match(saved.failure, /route to the internet/);
  assert.equal(texts(saved).length, 4);
});

test('connected at the start: nothing is started and nothing is recorded', async () => {
  await assert.rejects(stage1(normal, { network: async () => ['a route to the internet exists'] }),
    /Claude Code was not started/);
});

test('a planted marker in a request stops the stage and is recorded', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'aic-capture-'));
  const spawn = (command, args, options) => {
    const child = program(normal)(command, args, options);
    const finish = child.stdin.end;
    child.stdin.end = async () => {
      await post(options.env.ANTHROPIC_BASE_URL, DUMMY_KEY, 'MARKER-USER-INSTRUCTIONS');
      await finish();
    };
    return child;
  };
  const saved = await captureStage(folder, {
    network: async () => [], makeAdapter: (options) => claudeCodeAdapter({ ...options, spawn }),
  });
  assert.match(saved.failure, /planted marker/);
  assert.equal(saved.results.length, 1);
  rmSync(folder, { recursive: true, force: true });
});

test('any plugin still fails the start-up check, and is named', async () => {
  const { isolationProblems } = await import('../engine/adapters/claude-code.mjs');
  const report = { tools: [], mcp_servers: [], plugins: [privacy, { name: 'made-up', path: 'C:\\somewhere' }] };
  assert.deepEqual(isolationProblems(report, []), ['a plugin (made-up)']);
  assert.deepEqual(isolationProblems({ ...report, plugins: [privacy] }, []), []);
});
