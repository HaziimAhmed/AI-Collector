// The status rules. LIVE must be impossible without a successful check on a REAL transport.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeStatus, STATUSES, HEALTH_MAX_AGE_MS } from '../src/connectors/status.mjs';
import { CATALOG } from '../src/connectors/catalog.mjs';

const NOW = Date.UTC(2026, 5, 1, 12);
const G = 'https://www.googleapis.com/auth/';
const signedIn = (extra = {}) => ({ connected: true, grantedScopes: [`${G}spreadsheets.readonly`, `${G}drive.metadata.readonly`], reconnectNeeded: false, refreshExpired: false, refreshWarning: false, ...extra });
const goodCheck = (extra = {}) => ({ ok: true, checked: true, at: NOW - 3600_000, transportKind: 'real', ...extra });
const status = (input) => computeStatus({ now: NOW, ...input });

test('every answer is exactly one of the five words, with a reason and a next step', () => {
  const results = [
    status({ definition: CATALOG.google, credentialState: { connected: false } }),
    status({ definition: CATALOG.google, credentialState: signedIn(), lastHealth: goodCheck() }),
    status({ definition: CATALOG.tiktok, credentialState: signedIn() }),
    status({ definition: CATALOG.google, adapterKind: 'mock' }),
    status({ definition: CATALOG.google, credentialState: signedIn() }),
  ];
  for (const r of results) {
    assert.ok(STATUSES.includes(r.status), r.status);
    assert.ok(r.reason.length > 5 && r.nextStep.length > 5);
  }
});

test('no credentials -> AUTHENTICATION REQUIRED', () => {
  const r = status({ definition: CATALOG.google, credentialState: { connected: false, reconnectNeeded: false } });
  assert.equal(r.status, 'AUTHENTICATION REQUIRED');
  assert.match(r.nextStep, /Connections/);
});

test('a reconnect flag or a run-out weekly sign-in -> AUTHENTICATION REQUIRED with a Reconnect step', () => {
  const a = status({ definition: CATALOG.google, credentialState: { connected: false, reconnectNeeded: true, reconnectReason: 'invalid_grant' } });
  assert.equal(a.status, 'AUTHENTICATION REQUIRED');
  assert.match(a.nextStep, /Reconnect/);
  const b = status({ definition: CATALOG.google, credentialState: { connected: false, refreshExpired: true } });
  assert.equal(b.status, 'AUTHENTICATION REQUIRED');
});

test('a whole-service block -> BLOCKED, until the owner confirms', () => {
  const tiktok = status({ definition: CATALOG.tiktok, credentialState: signedIn() });
  assert.equal(tiktok.status, 'BLOCKED');
  assert.match(tiktok.reason, /company-only/);
  const metricool = status({ definition: CATALOG.metricool, credentialState: signedIn() });
  assert.equal(metricool.status, 'BLOCKED');
  assert.match(metricool.reason, /Advanced plan/);
  // BLOCKED wins even with no credentials: there is nothing the owner can sign in to yet
  assert.equal(status({ definition: CATALOG.tiktok, credentialState: { connected: false } }).status, 'BLOCKED');
  // once confirmed, the next rule applies
  assert.equal(status({ definition: CATALOG.tiktok, credentialState: { connected: false }, confirmations: { tiktokDeveloperApproval: true } }).status, 'AUTHENTICATION REQUIRED');
});

test('a mock adapter -> MOCK', () => {
  assert.equal(status({ definition: CATALOG.google, adapterKind: 'mock', credentialState: signedIn(), lastHealth: goodCheck() }).status, 'MOCK');
});

test('LIVE needs credentials, a real, successful, fresh health check and every main capability', () => {
  const r = status({ definition: CATALOG.google, credentialState: signedIn(), lastHealth: goodCheck() });
  assert.equal(r.status, 'LIVE');
});

test('LIVE is impossible through a mock or a loopback (fake local server) check', () => {
  for (const transportKind of ['mock', 'loopback']) {
    const r = status({ definition: CATALOG.google, credentialState: signedIn(), lastHealth: goodCheck({ transportKind }) });
    assert.equal(r.status, 'MOCK', transportKind);
    assert.notEqual(r.status, 'LIVE');
  }
  // and a denied transport (no network) can not be LIVE either
  assert.equal(status({ definition: CATALOG.google, credentialState: signedIn(), lastHealth: { ok: false, checked: false, at: NOW, transportKind: 'denied' } }).status, 'PARTIAL');
  // exhaustive: only transportKind "real" can ever give LIVE
  for (const kind of ['mock', 'loopback', 'denied', 'fake', undefined, null, 'REAL', 'real ']) {
    assert.notEqual(status({ definition: CATALOG.google, credentialState: signedIn(), lastHealth: goodCheck({ transportKind: kind }) }).status, 'LIVE', String(kind));
  }
});

test('credentials but no check, a failed check, or a stale check -> PARTIAL', () => {
  const never = status({ definition: CATALOG.google, credentialState: signedIn(), lastHealth: null });
  assert.equal(never.status, 'PARTIAL');
  assert.match(never.reason, /never checked/);
  assert.equal(status({ definition: CATALOG.google, credentialState: signedIn(), lastHealth: goodCheck({ ok: false }) }).status, 'PARTIAL');
  assert.equal(status({ definition: CATALOG.google, credentialState: signedIn(), lastHealth: goodCheck({ at: NOW - HEALTH_MAX_AGE_MS - 1 }) }).status, 'PARTIAL');
  assert.equal(status({ definition: CATALOG.google, credentialState: signedIn(), lastHealth: goodCheck({ at: NOW - HEALTH_MAX_AGE_MS + 1000 }) }).status, 'LIVE');
});

test('a missing main permission, or blocked capabilities, -> PARTIAL', () => {
  const noSheets = status({ definition: CATALOG.google, credentialState: signedIn({ grantedScopes: [`${G}drive.metadata.readonly`] }), lastHealth: goodCheck() });
  assert.equal(noSheets.status, 'PARTIAL');
  assert.match(noSheets.reason, /sheets-read/);
  // Meta: connected and checked, but every write action is blocked by the owner rule
  const meta = status({ definition: CATALOG.meta, credentialState: { connected: true, grantedScopes: ['ads_read', 'read_insights'] }, lastHealth: goodCheck() });
  assert.equal(meta.status, 'PARTIAL');
  assert.ok(meta.limited.some((l) => l.startsWith('create-campaign')));
  // WhatsApp: sending works, inbound is blocked
  const wa = status({ definition: CATALOG.whatsapp, credentialState: { connected: true, grantedScopes: [] }, lastHealth: goodCheck() });
  assert.equal(wa.status, 'PARTIAL');
  assert.ok(wa.limited.some((l) => l.startsWith('inbound-webhook')));
  // Canva: autofill needs Enterprise
  const canva = status({ definition: CATALOG.canva, credentialState: { connected: true, grantedScopes: ['profile:read', 'design:meta:read', 'design:content:read'] }, lastHealth: goodCheck() });
  assert.equal(canva.status, 'PARTIAL');
  assert.ok(canva.limited.some((l) => l.startsWith('autofill')));
  assert.equal(status({ definition: CATALOG.canva, credentialState: { connected: true, grantedScopes: ['profile:read', 'design:meta:read', 'design:content:read', 'design:content:write'] }, lastHealth: goodCheck(), confirmations: { canvaEnterprise: true } }).status, 'LIVE');
});

test('a sign-in that ends within a day gives a warning but keeps the status', () => {
  const r = status({ definition: CATALOG.google, credentialState: signedIn({ refreshWarning: true }), lastHealth: goodCheck() });
  assert.equal(r.status, 'LIVE');
  assert.equal(r.warnings.length, 1);
});
