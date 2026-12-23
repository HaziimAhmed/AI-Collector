// AI Hub: the status view is honest (one status word each, never LIVE) and carries no secret.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHub } from '../src/hub/index.mjs';
import { STATUS_WORDS } from '../src/hub/errors.mjs';
import { createMockTransport } from '../src/hub/transport.mjs';

const KEYS = { anthropic: 'sk-test-not-real-0000000001', openai: 'test-key-not-real-0002' };
const SECRET_SHAPE = /\bsk-[A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._~+/=-]{12,}|\b(?:ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{16,}|\bAKIA[0-9A-Z]{16}\b|AIza[0-9A-Za-z_-]{30,}|x-api-key|authorization/i;

async function busyHub() {
  const transport = createMockTransport(() => { throw new Error('must not be reached'); });
  const hub = createHub({ transport, now: () => new Date('2026-12-14T10:00:00Z') });
  for (const [id, key] of Object.entries(KEYS)) hub.setKey(id, key);
  return { hub, transport };
}

test('status: every item has exactly one honest status word and nothing is LIVE', async () => {
  const { hub } = await busyHub();
  hub.registerMcp({ name: 'notes-server', transport: 'stdio', command: 'run-notes', tools: ['read-notes'] });
  const s = hub.status();
  for (const part of ['providers', 'routing', 'agents', 'skills', 'tools', 'mcp']) {
    assert.ok(Array.isArray(s[part]) && s[part].length > 0, part);
    for (const item of s[part]) assert.ok(STATUS_WORDS.includes(item.status), `${part}: ${JSON.stringify(item).slice(0, 80)}`);
  }
  assert.equal(s.summary.LIVE, 0);
  assert.equal(Object.values(s.summary).reduce((a, b) => a + b, 0), ['providers', 'routing', 'agents', 'skills', 'tools', 'mcp'].reduce((n, p) => n + s[p].length, 0));
  assert.equal(s.stage.liveCalls, false);
  assert.equal(s.stage.approvedStage, 1);
  const byId = Object.fromEntries(s.providers.map((p) => [p.id, p]));
  assert.equal(byId.mock.status, 'MOCK');
  assert.equal(byId.anthropic.status, 'BLOCKED'); // a key is held, and it is still blocked
  assert.equal(byId.anthropic.keyHeld, true);
  assert.equal(byId.openai.status, 'BLOCKED');
  assert.equal(byId['google-gemini'].status, 'BLOCKED');
  assert.equal(byId.anthropic.pricing.pricesVerified, false);
  assert.ok(s.routing.every((r) => r.status === 'MOCK' && r.provider === 'mock'));
  assert.match(s.routing[0].explanation, /mock/);
  assert.ok(s.tools.some((t) => t.name === 'text-stats' && t.status === 'PARTIAL'));
});

test('status is JSON-safe and no key value or secret-shaped text appears anywhere the hub reports', async () => {
  const { hub, transport } = await busyHub();
  // Make the hub do a lot, then look at everything it can emit.
  const seen = [];
  const note = (x) => seen.push(JSON.stringify(x));
  note(await hub.delegate({ task: 'lead-review' }));
  note(await hub.runSkill('summarize-brief', { brief: 'A short brief.' }));
  note(await hub.complete({ taskClass: 'draft', prompt: 'Write one line.' }));
  note(await hub.checkProvider('anthropic'));
  note(await hub.checkProvider('mock'));
  note(await hub.callTool({ tool: 'clock' }));
  hub.registerMcp({ name: 'srv', transport: 'stdio', command: 'run-me', tools: ['read-x'] });
  note(hub.connectMcp('srv'));
  for (const call of [() => hub.route('draft', { provider: 'anthropic' }), () => hub.route('draft', { provider: 'openai' })]) {
    try { call(); } catch (error) { note({ message: error.message, name: error.name }); }
  }
  note(hub.status());
  note(hub.auditLog());
  note(hub.agents.list());
  note(hub.skills.list());
  for (const text of seen) {
    for (const key of Object.values(KEYS)) assert.ok(!text.includes(key), 'a key value leaked');
    assert.ok(!SECRET_SHAPE.test(text), `secret-shaped text found: ${SECRET_SHAPE.exec(text)?.[0]}`);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(hub.status())), JSON.parse(JSON.stringify(hub.status())));
  assert.equal(transport.calls.length, 0, 'the transport was never touched');
  assert.ok(!hub.auditLog().some((e) => /key/i.test(JSON.stringify(e)) && Object.values(KEYS).some((k) => JSON.stringify(e).includes(k))));
});

test('setKey validates, the key never comes back, and an invalid key store is refused', () => {
  const hub = createHub();
  assert.equal(hub.hasKey('anthropic'), false);
  assert.throws(() => hub.setKey('anthropic', 'short'), /does not look like a key/);
  hub.setKey('anthropic', KEYS.anthropic);
  assert.equal(hub.hasKey('anthropic'), true);
  assert.ok(!JSON.stringify(Object.keys(hub)).includes('key') || typeof hub.hasKey === 'function');
  assert.ok(!Object.values(hub).some((v) => typeof v === 'string' && v.includes(KEYS.anthropic)));
  hub.removeKey('anthropic');
  assert.equal(hub.hasKey('anthropic'), false);
  assert.throws(() => createHub({ keys: { has() {} } }), /has, get, set and remove/);
  assert.throws(() => createHub({ audit: 'loud' }), /audit must be a function/);
});
