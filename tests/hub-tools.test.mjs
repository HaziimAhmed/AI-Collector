// AI Hub: tools, schema validation, permission classes, approval tokens, MCP descriptors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHub } from '../src/hub/index.mjs';
import { validateInput, adToolRefusal, createToolRegistry, createApprovals, MAX_RESULT_CHARS } from '../src/hub/tools.mjs';
import { ToolRefused } from '../src/hub/errors.mjs';

const schema = {
  type: 'object', required: ['name', 'count'],
  properties: {
    name: { type: 'string', minLength: 2, maxLength: 5, pattern: '^[a-z]+$' },
    count: { type: 'integer', minimum: 1, maximum: 10 },
    mode: { type: 'string', enum: ['a', 'b'] },
    tags: { type: 'array', maxItems: 2, items: { type: 'string' } },
    nested: { type: 'object', properties: { ok: { type: 'boolean' } } },
  },
};

test('schema validation: types, ranges, enums, arrays, required fields, extra fields, prototype keys', () => {
  assert.deepEqual(validateInput(schema, { name: 'abc', count: 3, mode: 'a', tags: ['x'], nested: { ok: true } }), []);
  const fails = (value, pattern) => assert.match(validateInput(schema, value).join('|'), pattern);
  fails({ count: 3 }, /name: is required/);
  fails({ name: 'abc', count: 3.5 }, /count: should be integer/);
  fails({ name: 'abc', count: 11 }, /above 10/);
  fails({ name: 'a', count: 3 }, /shorter than 2/);
  fails({ name: 'abcdefg', count: 3 }, /longer than 5/);
  fails({ name: 'ABC', count: 3 }, /pattern/);
  fails({ name: 'abc', count: 3, mode: 'z' }, /must be one of/);
  fails({ name: 'abc', count: 3, tags: ['a', 'b', 'c'] }, /more than 2 items/);
  fails({ name: 'abc', count: 3, tags: [1] }, /tags\[0\]: should be string/);
  fails({ name: 'abc', count: 3, nested: { ok: 'yes' } }, /nested.ok: should be boolean/);
  fails({ name: 'abc', count: 3, extra: 1 }, /not an allowed field/);
  fails('text', /should be object/);
  fails([], /should be object/);
  fails(JSON.parse('{"name":"abc","count":3,"__proto__":{"x":1}}'), /__proto__: not allowed/);
  assert.match(validateInput({ type: 'object', properties: { n: { type: 'number' } } }, { n: Infinity }).join(), /should be number/);
});

test('no advertising tool can be registered, by name, description or as an MCP declared tool', () => {
  const hub = createHub();
  const base = { permission: 'read', inputSchema: { type: 'object', properties: {} }, execute: () => ({}) };
  for (const name of ['meta-ads-insights', 'google_ads.update', 'boost-post', 'campaign-create', 'adset-pause', 'set-budget', 'facebook.publish', 'ads']) {
    assert.throws(() => hub.registerTool({ ...base, name }), ToolRefused, name);
  }
  assert.throws(() => hub.registerTool({ ...base, name: 'quiet-tool', description: 'Pauses a campaign in Meta Ads' }), /advertising/);
  assert.match(adToolRefusal('ok-tool', 'Edits the Ads Manager account'), /advertising/);
  assert.equal(adToolRefusal('text-stats', 'Counts words.'), null);
  // None of them are in the hub, and an MCP server cannot make one callable.
  hub.registerMcp({ name: 'ads-server', transport: 'http', url: 'https://mcp.example.test/ads', tools: ['meta-ads-get', 'summarize'] });
  const server = hub.status().mcp[0];
  assert.ok(server.declaredTools.every((t) => t.callable === false));
  assert.match(server.declaredTools[0].reason, /advertising/);
  assert.ok(!hub.status().tools.some((t) => /ads|meta|campaign|budget|boost/.test(t.name)));
});

test('permission classes: read runs; write, spend and publish are blocked by default', async () => {
  let ran = 0;
  const hub = createHub();
  const tool = (name, permission, mock = true) => hub.registerTool({ name, permission, mock, description: 'A test tool.', inputSchema: { type: 'object', properties: { note: { type: 'string' } } }, execute: ({ note }) => { ran += 1; return { echoed: note ?? null }; } });
  tool('write-note', 'write');
  tool('send-payment', 'spend');
  tool('post-update', 'publish');
  for (const name of ['write-note', 'send-payment', 'post-update']) {
    const r = await hub.callTool({ tool: name, input: { note: 'hi' } });
    assert.equal(r.ok, false, name);
    assert.equal(r.stage, 'permission');
    assert.equal(r.status, 'BLOCKED');
    assert.match(r.error, /blocked by default/);
  }
  assert.equal(ran, 0);
  assert.deepEqual(hub.status().tools.filter((t) => t.permission !== 'read').map((t) => t.status), ['BLOCKED', 'BLOCKED', 'BLOCKED']);
  // Spend and publish tools may only exist with a mock executor at this stage.
  assert.throws(() => hub.registerTool({ name: 'real-spend', permission: 'spend', inputSchema: { type: 'object' }, execute: () => 1 }), /mock executor/);
  assert.throws(() => hub.registerTool({ name: 'weird', permission: 'root', inputSchema: { type: 'object' }, execute: () => 1 }), /permission must be/);
  const read = await hub.callTool({ tool: 'text-stats', input: { text: 'one two three' } });
  assert.deepEqual(read.result, { characters: 13, words: 3, lines: 1 });
});

test('approval path: a token is for one tool, one exact input, one use, and it expires', async () => {
  let t = Date.parse('2026-12-14T10:00:00Z');
  const approvals = createApprovals({ now: () => new Date(t), ttlMs: 60_000 });
  const events = [];
  const reg = createToolRegistry({ approvals, audit: (e) => events.push(e) });
  const run = [];
  for (const name of ['save-note', 'other-write']) {
    reg.register({ name, permission: 'write', mock: true, inputSchema: { type: 'object', properties: { note: { type: 'string' } } }, execute: (i) => { run.push([name, i.note]); return { saved: true }; } });
  }
  const input = { note: 'draft one' };
  const token = approvals.issue({ tool: 'save-note', input, owner: 'owner' });
  assert.equal((await reg.callTool({ tool: 'save-note', input: { note: 'different' }, approval: token })).stage, 'approval'); // different input; token is NOT spent
  assert.equal((await reg.callTool({ tool: 'other-write', input, approval: token })).stage, 'approval'); // different tool
  assert.equal((await reg.callTool({ tool: 'save-note', input, approval: 'approval-made-up' })).stage, 'approval');
  const ok = await reg.callTool({ tool: 'save-note', input, approval: token });
  assert.equal(ok.ok, true);
  assert.equal(ok.mock, true);
  assert.deepEqual(run, [['save-note', 'draft one']]);
  const again = await reg.callTool({ tool: 'save-note', input, approval: token });
  assert.equal(again.ok, false);
  assert.match(again.error, /already used/);
  const late = approvals.issue({ tool: 'save-note', input, owner: 'owner' });
  t += 61_000;
  assert.match((await reg.callTool({ tool: 'save-note', input, approval: late })).error, /expired/);
  assert.throws(() => approvals.issue({ tool: 'save-note', input }), /owner/);
  // Every call, allowed or not, was audited, and no input value is in the audit.
  assert.ok(events.filter((e) => e.type === 'tool.call').length >= 6);
  assert.ok(!JSON.stringify(events).includes('draft one'));
});

test('the pipeline order is validate, permission, approval, executor; failures and big results are handled', async () => {
  const hub = createHub();
  assert.equal((await hub.callTool({ tool: 'nope' })).stage, 'lookup');
  assert.equal((await hub.callTool({ tool: 'text-stats', input: { text: 5 } })).stage, 'validate');
  assert.equal((await hub.callTool({ tool: 'text-stats', input: { text: 'a', extra: 1 } })).stage, 'validate');
  hub.registerTool({ name: 'explodes', permission: 'read', mock: true, inputSchema: { type: 'object' }, execute: () => { throw new Error('boom'); } });
  hub.registerTool({ name: 'too-big', permission: 'read', mock: true, inputSchema: { type: 'object' }, execute: () => ({ text: 'x'.repeat(MAX_RESULT_CHARS) }) });
  const bad = await hub.callTool({ tool: 'explodes' });
  assert.equal(bad.ok, false);
  assert.equal(bad.stage, 'execute');
  assert.match(bad.error, /boom/);
  assert.equal((await hub.callTool({ tool: 'too-big' })).ok, false);
  const dept = await hub.callTool({ tool: 'department-lookup', input: { department: 'marketing' } });
  assert.equal(dept.result.department, 'marketing');
  assert.ok((await hub.callTool({ tool: 'clock' })).result.nowIso);
  // If the audit log cannot be written, the tool does not run.
  let ran = false;
  const reg = createToolRegistry({ audit: () => { throw new Error('disk full'); } });
  reg.register({ name: 'quiet', permission: 'read', inputSchema: { type: 'object' }, execute: () => { ran = true; return {}; } });
  const r = await reg.callTool({ tool: 'quiet' });
  assert.equal(r.ok, false);
  assert.equal(r.stage, 'audit');
  assert.equal(ran, false);
});

test('MCP: descriptors are kept, connect() refuses, no process is spawned and the status is BLOCKED', () => {
  const spawned = [];
  const original = {};
  for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
    original[name] = childProcess[name];
    childProcess[name] = (...args) => { spawned.push([name, args[0]]); throw new Error('no processes in this test'); };
  }
  try {
    const hub = createHub();
    hub.registerMcp({ name: 'notes-server', transport: 'stdio', command: 'node server.js --token=secret-not-real', tools: ['read-notes', 'search-notes'] });
    hub.registerMcp({ name: 'files-server', transport: 'http', url: 'https://mcp.example.test/files', tools: ['list-files'] });
    const result = hub.connectMcp('notes-server');
    assert.equal(result.connected, false);
    assert.equal(result.status, 'BLOCKED');
    assert.match(result.reason, /no process is spawned/);
    assert.equal(hub.connectMcp('files-server').connected, false);
    assert.deepEqual(spawned, []);
    const listed = hub.status().mcp;
    assert.deepEqual(listed.map((s) => s.status), ['BLOCKED', 'BLOCKED']);
    assert.deepEqual(listed[0].declaredTools.map((t) => t.name), ['read-notes', 'search-notes']);
    assert.ok(!JSON.stringify(listed).includes('secret-not-real'), 'the command text is not shown');
    assert.ok(hub.auditLog().some((e) => e.type === 'mcp.connect-refused'));
    // Validation.
    assert.throws(() => hub.registerMcp({ name: 'x', transport: 'carrier-pigeon' }), /transport/);
    assert.throws(() => hub.registerMcp({ name: 'x', transport: 'stdio' }), /command/);
    assert.throws(() => hub.registerMcp({ name: 'x', transport: 'http', url: 'file:///etc' }), /http or https/);
    assert.throws(() => hub.registerMcp({ name: 'notes-server', transport: 'stdio', command: 'x' }), /already exists/);
    assert.throws(() => hub.connectMcp('ghost'), /Unknown MCP server/);
  } finally {
    Object.assign(childProcess, original);
  }
});

test('only the transport file may use a network module; nothing in the hub spawns a process', () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'hub');
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.mjs'))) {
    const text = readFileSync(path.join(dir, file), 'utf8');
    assert.ok(!/child_process|node:vm|\beval\(|new Function\(/.test(text), `${file} must not start processes or evaluate text`);
    if (file !== 'transport-http.mjs') assert.ok(!/node:(http|https|net|dns|dgram|tls)|\bfetch\(/.test(text), `${file} must not touch the network`);
  }
});
