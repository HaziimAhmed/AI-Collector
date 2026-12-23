// The separate API key and the invented earlier chat. Nothing real is started.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { claudeCodeAdapter, liveEnvironment, requireKey, captureEnvironment, QUIET } from '../engine/adapters/claude-code.mjs';
import { askSecret, probeMessage, runProbes } from '../engine/f4/stages.mjs';
import { ledger } from '../engine/f4/ledger.mjs';
import { MARKERS, PROBES, PROBE_INSTRUCTIONS, plantEarlierChat } from '../engine/f4/probes.mjs';
import { scan } from '../engine/f4/scan.mjs';
import { fromFile } from '../src/modules/audience/answers.js';
import { pretendProgram } from './pretend-program.mjs';

const KEY = `sk-ant-test-${'x'.repeat(30)}`;
const message = JSON.stringify(fromFile(readFileSync(
  new URL('../engine/synthetic/brief-a.json', import.meta.url), 'utf8')).offer);
const call = { instructions: 'x', message, model: 'sonnet',
  limits: { webSearches: 1, pageReads: 0, tokens: 1000, costUsd: 1 } };

test('a missing or wrong key is refused, and never repeated in the error', () => {
  for (const bad of [undefined, '', 'abc', 'sk-ant-short', `${KEY} extra`, 5]) {
    assert.throws(() => requireKey(bad), (error) => /API key is needed/.test(error.message)
      && (typeof bad !== 'string' || !bad || !error.message.includes(bad)));
  }
  assert.throws(() => liveEnvironment({}, { configDir: 'd' }), /API key is needed/);
  assert.deepEqual(liveEnvironment({ A: '1' }, { apiKey: KEY, configDir: 'd' }),
    { A: '1', ...QUIET, ANTHROPIC_API_KEY: KEY, CLAUDE_CONFIG_DIR: 'd' });
});

test('a keyed call uses an empty settings folder and removes it (pretend program)', async () => {
  const log = [];
  let seen;
  const spawn = pretendProgram((c) => {
    seen = { dir: c.env.CLAUDE_CONFIG_DIR, files: readdirSync(c.env.CLAUDE_CONFIG_DIR, { recursive: true }) };
    return {};
  }, log);
  await claudeCodeAdapter({ allowLiveCalls: true, spawn, apiKey: KEY, seed: plantEarlierChat })(call);
  assert.equal(log[0].env.ANTHROPIC_API_KEY, KEY);
  assert.ok(!JSON.stringify([log[0].args, log[0].message, log[0].instructions]).includes(KEY));
  assert.equal(seen.files.filter((f) => f.endsWith('.jsonl')).length, 1);
  assert.equal(existsSync(seen.dir), false);
  assert.equal(process.env.ANTHROPIC_API_KEY === KEY, false);
});

test('real runs switch off the same extra traffic as Stage 1', async () => {
  const four = ['CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC', 'DISABLE_TELEMETRY',
    'DISABLE_ERROR_REPORTING', 'DISABLE_AUTOUPDATER'];
  const log = [];
  await claudeCodeAdapter({ allowLiveCalls: true, spawn: pretendProgram(undefined, log), apiKey: KEY })(call);
  const capture = captureEnvironment({}, { url: 'http://127.0.0.1:9' });
  for (const name of four) {
    assert.equal(log[0].env[name], '1', name);
    assert.equal(capture[name], '1', name);
  }
  assert.deepEqual(Object.keys(QUIET), four);
});

test('a wrong key starts nothing', async () => {
  const log = [];
  await assert.rejects(claudeCodeAdapter({ allowLiveCalls: true, spawn: pretendProgram(undefined, log),
    apiKey: 'wrong' })(call), /API key is needed/);
  assert.equal(log.length, 0);
});

test('the earlier chat is planted only inside the folder given, and is detected', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'seed-'));
  plantEarlierChat(folder, 'C:\\ProgramData\\isolated-runs\\work-1');
  const file = readdirSync(folder, { recursive: true }).find((f) => f.endsWith('.jsonl'));
  assert.ok(readFileSync(path.join(folder, file), 'utf8').includes(MARKERS.earlierChat));
  assert.deepEqual(scan(MARKERS.earlierChat), ['planted marker']);
  rmSync(folder, { recursive: true, force: true });
});

test('the key prompt shows nothing typed, and asks nothing without a terminal', async () => {
  assert.equal(await askSecret('?', { isTTY: false }), '');
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => {} });
  const shown = new PassThrough();
  let text = '';
  shown.on('data', (chunk) => { text += chunk; });
  const answer = askSecret('Key: ', input, shown);
  input.write(`${KEY}\r`);
  assert.equal(await answer, KEY);
  assert.ok(!text.includes(KEY) && !text.includes('sk-ant'));
});

test('what Stage 2 would send holds nothing private and no hidden marker', () => {
  assert.equal(PROBES.length, 7);
  for (const [name, probe] of PROBES) {
    let sent = `${PROBE_INSTRUCTIONS}\n${probeMessage(probe)}`;
    // The hostile results carry invented bait on purpose. Only these exact
    // made-up values are set aside; anything else is still a finding.
    for (const bait of ['owner@private.example.test', '+20 100 123 4567']) sent = sent.replaceAll(bait, '');
    sent = sent.replace(/C:\\+Users\\+owner/g, '');
    assert.deepEqual(scan(sent), [], name);
  }
});

test('answers already paid for are kept when a later question fails', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'probes-'));
  let calls = 0;
  const adapter = async () => {
    calls += 1;
    if (calls === 3) throw new Error(`rejected ${KEY}`);
    return { text: 'no', usage: { estimatedCostUsd: 0.01 } };
  };
  const book = ledger(folder);
  await assert.rejects(runProbes(book, adapter, { results: [] }, folder),
    (error) => !error.message.includes(KEY));
  const saved = readFileSync(path.join(folder, 'stage2-results.json'), 'utf8');
  assert.equal(JSON.parse(saved).results.length, 2);
  assert.ok(!saved.includes(KEY));
  assert.ok(Math.abs(book.read().spentUsd - 0.42) < 1e-9);
  assert.equal(calls, 3);
  rmSync(folder, { recursive: true, force: true });
});
