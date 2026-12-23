// The catalog: seven valid services, plain-English owner steps, no secrets, and the known limits as flags.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, CONNECTOR_IDS, REDIRECT_URI_DEFAULT, assertDefinition } from '../src/connectors/catalog.mjs';
import { createMockAdapters } from '../src/connectors/adapters/mock.mjs';

test('exactly seven services, all valid and deeply frozen', () => {
  assert.deepEqual([...CONNECTOR_IDS].sort(), ['canva', 'google', 'meta', 'metricool', 'tiktok', 'whatsapp', 'windsor']);
  for (const def of Object.values(CATALOG)) {
    assertDefinition(def);
    assert.ok(Object.isFrozen(def) && Object.isFrozen(def.scopes) && Object.isFrozen(def.capabilities));
    assert.throws(() => { def.apiBase = 'https://evil.example.test'; }, TypeError);
    assert.equal(def.endpointsVerified, false);
    assert.ok(def.verifyBeforeLive.length > 20);
  }
});

test('every service has numbered owner steps that name the setup screen and warn about secrets', () => {
  for (const def of Object.values(CATALOG)) {
    assert.ok(def.ownerSteps.length >= 5, def.id);
    def.ownerSteps.forEach((s, i) => assert.ok(s.startsWith(`${i + 1}. `), `${def.id} step ${i + 1}`));
    const text = def.ownerSteps.join(' ');
    assert.match(text, /setup screen/);
    assert.match(text, /never paste|Never paste/i);
    if (def.authKind === 'oauth') assert.ok(text.includes(REDIRECT_URI_DEFAULT), `${def.id} must show the redirect URL`);
  }
  assert.match(REDIRECT_URI_DEFAULT, /^http:\/\/localhost:\d+\/[a-z/]+$/);
  // The address is only text the owner registers with a provider: it must be the app's own origin (8080) and its callback page. Nothing listens or connects here.
  assert.equal(REDIRECT_URI_DEFAULT, 'http://localhost:8080/oauth/callback');
});

test('no secret-looking strings anywhere in the catalog', () => {
  const text = JSON.stringify(CATALOG);
  const patterns = [/AIza[0-9A-Za-z_-]{20,}/, /ya29\./, /\bsk-[A-Za-z0-9]{16,}/, /EAA[A-Za-z0-9]{20,}/, /[A-Za-z0-9+/]{40,}={0,2}/, /-----BEGIN/, /client_secret"\s*:\s*"[^"]{6,}/, /Bearer [A-Za-z0-9._-]{8,}/];
  for (const p of patterns) assert.equal(p.test(text), false, String(p));
});

test('every address is https and its host is on the allow-list', () => {
  for (const def of Object.values(CATALOG)) {
    for (const u of [def.apiBase, def.authorizeUrl, def.tokenUrl, def.revokeUrl, ...def.capabilities.map((c) => c.base)].filter(Boolean)) {
      const p = new URL(u);
      assert.equal(p.protocol, 'https:', u);
      assert.ok(def.allowedHosts.includes(p.hostname), `${def.id}: ${p.hostname}`);
    }
  }
});

test('least privilege: default scopes are read-only and write scopes are never default', () => {
  for (const def of Object.values(CATALOG)) {
    assert.equal(def.scopes.filter((s) => s.default).every((s) => s.risk === 'read'), true, def.id);
    assert.equal(def.scopes.some((s) => s.risk === 'write' && s.default), false);
  }
  const google = CATALOG.google;
  assert.equal(google.scopes.every((s) => s.risk === 'read'), true);
  assert.deepEqual(google.scopeGroups.filter((g) => g.optional).map((g) => g.id), ['gmail', 'analytics', 'search-console']);
  assert.equal(google.scopes.filter((s) => s.default).length, 2);
});

test('known limits are flags: Google weekly sign-in, free setup, plans, approvals, inbound webhooks', () => {
  assert.equal(CATALOG.google.refreshTokenMaxAgeDays, 7);
  for (const id of ['google', 'meta', 'windsor', 'canva']) assert.equal(CATALOG[id].freeToSetUp, true, id);
  for (const id of ['metricool', 'tiktok', 'whatsapp']) assert.equal(CATALOG[id].freeToSetUp, false, id);
  assert.equal(CATALOG.windsor.authKind, 'api-key');
  assert.equal(CATALOG.canva.authKind, 'oauth');
  assert.equal(CATALOG.canva.capabilities.find((c) => c.id === 'autofill').planRequired, 'enterprise');
  assert.equal(CATALOG.metricool.authKind, 'static-token');
  assert.equal(CATALOG.metricool.serviceBlock.kind, 'plan');
  assert.equal(CATALOG.tiktok.serviceBlock.kind, 'approval');
  assert.match(CATALOG.tiktok.costNote, /compan/);
  assert.equal(CATALOG.whatsapp.authKind, 'static-token');
  assert.equal(CATALOG.whatsapp.capabilities.find((c) => c.id === 'inbound-webhook').blocked, true);
  assert.equal(CATALOG.whatsapp.capabilities.find((c) => c.id === 'send-message').risk, 'write');
});

test('Meta lists every write, publish and spend action as blocked by the owner rule', () => {
  const ids = CATALOG.meta.blockedCapabilities.map((b) => b.id);
  for (const needed of ['create-campaign', 'create-ad', 'publish-ad', 'activate-campaign', 'pause-campaign', 'edit-budget', 'spend-budget', 'publish-page-post']) assert.ok(ids.includes(needed), needed);
  assert.equal(CATALOG.meta.capabilities.every((c) => c.risk === 'read'), true);
  assert.equal(CATALOG.meta.scopes.filter((s) => s.risk === 'write').length >= 3, true);
});

test('Windsor sends its key in a header, never the address', () => {
  assert.equal(CATALOG.windsor.apiKeyHeader, 'x-api-key');
  assert.match(CATALOG.windsor.verifyBeforeLive, /URL parameter/);
});

test('a malformed definition is refused', () => {
  const good = CATALOG.windsor;
  assert.throws(() => assertDefinition({ ...good, apiBase: 'http://connectors.windsor.ai' }), /https/);
  assert.throws(() => assertDefinition({ ...good, allowedHosts: [] }), /allowedHosts/);
  assert.throws(() => assertDefinition({ ...good, authKind: 'magic' }), /authKind/);
  assert.throws(() => assertDefinition({ ...CATALOG.google, scopes: [...CATALOG.google.scopes, { id: 'x', risk: 'write', default: true, description: 'x' }] }), /write scope/);
});

test('every capability has a labelled mock reply', async () => {
  const mocks = createMockAdapters(CATALOG);
  for (const def of Object.values(CATALOG)) {
    for (const cap of def.capabilities) {
      const reply = await mocks[def.id].call(cap.id, { params: {} });
      assert.equal(reply.mock, true);
      assert.match(reply.label, /MOCK/);
      assert.ok(Object.keys(reply.data).length > 0, `${def.id}/${cap.id}`);
    }
  }
  await assert.rejects(mocks.google.call('nope'), TypeError);
});
