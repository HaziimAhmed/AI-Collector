// OAuth sign-in (code + PKCE), refresh and credentials, over a REAL local server:
// real sockets, real HTTP, a real vault file. The fake provider checks the PKCE proof itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createCredentialService, createCodeVerifier, codeChallengeFor, STATE_TTL_MS } from '../src/connectors/oauth.mjs';
import { createHttpClient } from '../src/connectors/http.mjs';
import { createLoopbackFakeProvider } from '../src/connectors/loopback.mjs';
import { CATALOG, REDIRECT_URI_DEFAULT } from '../src/connectors/catalog.mjs';
import { makeTempVault, makeClock } from '../src/connectors/testing.mjs';

const DAY = 86_400_000;
const CLIENT = { clientId: 'test-client-id-not-real', clientSecret: 'test-client-secret-not-real-01' };
const SHEETS = 'https://www.googleapis.com/auth/spreadsheets.readonly';

async function setup({ definition = CATALOG.google, provider = {}, start } = {}) {
  const fake = await createLoopbackFakeProvider(provider);
  const clock = makeClock(start);
  const tv = makeTempVault({ now: clock.now });
  const def = fake.definition(definition);
  const http = createHttpClient({ transport: fake.transport, now: clock.now, sleep: async () => {} });
  const svc = createCredentialService({ vault: tv.vault, transport: fake.transport, http, definitions: new Map([[def.id, def]]), now: clock.now });
  svc.setClientCredentials(def.id, CLIENT);
  // Plays the part of the owner's browser: opens the sign-in link, gets back a code.
  async function signIn(id = def.id, scopes = [SHEETS]) {
    const { url, state } = svc.buildAuthorizationUrl(id, { scopes, redirectUri: REDIRECT_URI_DEFAULT });
    const answer = await (await fetch(url)).json();
    assert.equal(answer.state, state);
    return { state, code: answer.code, url };
  }
  const done = async () => { tv.cleanup(); await fake.close(); };
  return { fake, clock, tv, def, http, svc, signIn, done };
}

test('PKCE: the verifier is long enough and the challenge is base64url(SHA-256(verifier))', () => {
  // The worked example from RFC 7636, appendix B.
  assert.equal(codeChallengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  const v = createCodeVerifier();
  assert.match(v, /^[A-Za-z0-9_-]{43,128}$/);
  assert.notEqual(v, createCodeVerifier());
  assert.equal(codeChallengeFor(v), createHash('sha256').update(v).digest('base64url'));
});

test('the sign-in link has S256 PKCE, a random state, the scopes and the redirect address', async () => {
  const t = await setup();
  try {
    const a = t.svc.buildAuthorizationUrl('google', { scopes: [SHEETS], redirectUri: REDIRECT_URI_DEFAULT });
    const b = t.svc.buildAuthorizationUrl('google', { scopes: [SHEETS], redirectUri: REDIRECT_URI_DEFAULT });
    const q = new URL(a.url).searchParams;
    assert.equal(q.get('response_type'), 'code');
    assert.equal(q.get('code_challenge_method'), 'S256');
    assert.match(q.get('code_challenge'), /^[A-Za-z0-9_-]{43}$/);
    assert.equal(q.get('state'), a.state);
    assert.equal(q.get('scope'), SHEETS);
    assert.equal(q.get('redirect_uri'), REDIRECT_URI_DEFAULT);
    assert.equal(q.get('client_id'), CLIENT.clientId);
    assert.equal(q.get('access_type'), 'offline');
    assert.notEqual(a.state, b.state);
    assert.ok(a.state.length >= 30);
    assert.equal(a.url.includes(CLIENT.clientSecret), false); // the secret never goes in the link
  } finally { await t.done(); }
});

test('full sign-in over real HTTP: the server verifies PKCE, tokens land in the vault, not in plain files', async () => {
  const t = await setup();
  try {
    const { state, code } = await t.signIn();
    const result = await t.svc.completeAuthorization({ state, code, connectorId: 'google' });
    assert.deepEqual(result, { connectorId: 'google', scopes: [SHEETS], hasRefreshToken: true });
    assert.equal(t.fake.stats.exchange, 1);
    assert.ok(t.fake.seen.lastTokenForm.code_verifier.length >= 43);
    const token = (await t.svc.getAccessToken('google')).reveal();
    assert.match(token, /^fake-access-/);
    assert.equal(readFileSync(t.tv.file).includes(Buffer.from(token)), false);
    assert.equal(t.svc.credentialState('google').connected, true);
    assert.deepEqual(t.svc.credentialState('google').grantedScopes, [SHEETS]);
    assert.equal(JSON.stringify(t.tv.vault.list()).includes(token), false);
  } finally { await t.done(); }
});

test('a state works once: replay, unknown, wrong connector and expired states are refused', async () => {
  const t = await setup();
  try {
    const first = await t.signIn();
    await t.svc.completeAuthorization({ state: first.state, code: first.code });
    await assert.rejects(t.svc.completeAuthorization({ state: first.state, code: first.code }), (e) => e.code === 'AUTH_REQUIRED');
    await assert.rejects(t.svc.completeAuthorization({ state: 'never-issued', code: 'x' }), (e) => e.code === 'AUTH_REQUIRED');

    const other = await t.signIn();
    await assert.rejects(t.svc.completeAuthorization({ state: other.state, code: other.code, connectorId: 'meta' }), (e) => e.code === 'AUTH_REQUIRED' && /different service/.test(e.message));
    // that state is now burnt as well
    await assert.rejects(t.svc.completeAuthorization({ state: other.state, code: other.code, connectorId: 'google' }), (e) => e.code === 'AUTH_REQUIRED');

    const late = await t.signIn();
    t.clock.advance(STATE_TTL_MS + 1);
    await assert.rejects(t.svc.completeAuthorization({ state: late.state, code: late.code }), (e) => /ran out of time/.test(e.message));
    assert.equal(t.svc.pendingCount(), 0);
  } finally { await t.done(); }
});

test('the server refuses a code whose PKCE proof does not match', async () => {
  const t = await setup();
  try {
    const { state, code } = await t.signIn();
    // Same code, but a different pending verifier: simulate by asking for a second link and using its state with the first code.
    const second = t.svc.buildAuthorizationUrl('google', { scopes: [SHEETS], redirectUri: REDIRECT_URI_DEFAULT });
    await assert.rejects(t.svc.completeAuthorization({ state: second.state, code }), (e) => e.providerError === 'invalid_grant' || e.code === 'UPSTREAM');
    assert.equal(t.svc.credentialState('google').connected, false);
    assert.ok(state);
  } finally { await t.done(); }
});

test('signing in needs the client id first', async () => {
  const t = await setup();
  try {
    t.svc.forgetClient('google');
    assert.throws(() => t.svc.buildAuthorizationUrl('google', { scopes: [SHEETS], redirectUri: REDIRECT_URI_DEFAULT }), (e) => e.code === 'AUTH_REQUIRED');
  } finally { await t.done(); }
});

test('refresh: 60 s margin, and ten callers at once cause exactly ONE refresh', async () => {
  const t = await setup();
  try {
    const { state, code } = await t.signIn();
    await t.svc.completeAuthorization({ state, code });
    const original = (await t.svc.getAccessToken('google')).reveal();

    t.clock.advance(3600_000 - 61_000); // 61 s left: still fine
    assert.equal((await t.svc.getAccessToken('google')).reveal(), original);
    assert.equal(t.fake.stats.refresh, 0);

    t.clock.advance(2_000); // 59 s left: refresh
    t.fake.behave.slowMs = 60; // keep the refresh in flight while the others arrive
    const results = await Promise.all(Array.from({ length: 10 }, () => t.svc.getAccessToken('google')));
    assert.equal(t.fake.stats.refresh, 1);
    const tokens = new Set(results.map((r) => r.reveal()));
    assert.equal(tokens.size, 1);
    assert.notEqual([...tokens][0], original);
  } finally { await t.done(); }
});

test('refresh-token rotation: the new refresh token replaces the old one and keeps working', async () => {
  const t = await setup({ provider: { rotateRefresh: true } });
  try {
    const { state, code } = await t.signIn();
    await t.svc.completeAuthorization({ state, code });
    const before = JSON.parse(t.tv.vault.get('google', 'tokens').reveal());
    t.clock.advance(3600_000);
    await t.svc.getAccessToken('google');
    const mid = JSON.parse(t.tv.vault.get('google', 'tokens').reveal());
    assert.notEqual(mid.refreshToken, before.refreshToken);
    assert.equal(mid.refreshIssuedAt, t.clock.now());
    t.clock.advance(3600_000);
    await t.svc.getAccessToken('google');
    assert.equal(t.fake.stats.refresh, 2);
    assert.notEqual(JSON.parse(t.tv.vault.get('google', 'tokens').reveal()).refreshToken, mid.refreshToken);
  } finally { await t.done(); }
});

test('without rotation the old refresh token is kept and its age is not reset', async () => {
  const t = await setup();
  try {
    const { state, code } = await t.signIn();
    await t.svc.completeAuthorization({ state, code });
    const before = JSON.parse(t.tv.vault.get('google', 'tokens').reveal());
    t.clock.advance(3600_000);
    await t.svc.getAccessToken('google');
    const after = JSON.parse(t.tv.vault.get('google', 'tokens').reveal());
    assert.equal(after.refreshToken, before.refreshToken);
    assert.equal(after.refreshIssuedAt, before.refreshIssuedAt);
  } finally { await t.done(); }
});

test('invalid_grant clears the tokens and marks that a reconnect is needed', async () => {
  const t = await setup();
  try {
    const { state, code } = await t.signIn();
    await t.svc.completeAuthorization({ state, code });
    t.fake.invalidateRefreshTokens();
    t.clock.advance(3600_000);
    await assert.rejects(t.svc.getAccessToken('google'), (e) => e.code === 'AUTH_REQUIRED');
    const s = t.svc.credentialState('google');
    assert.equal(s.connected, false);
    assert.equal(s.reconnectNeeded, true);
    assert.match(s.reconnectReason, /invalid_grant/);
    assert.equal(t.tv.vault.has('google', 'tokens'), false);
    assert.equal(t.tv.vault.has('google', 'client'), true); // the client id stays so reconnecting is quick

    // reconnecting clears the flag
    const again = await t.signIn();
    await t.svc.completeAuthorization({ state: again.state, code: again.code });
    assert.equal(t.svc.credentialState('google').reconnectNeeded, false);
    assert.equal(t.svc.credentialState('google').connected, true);
  } finally { await t.done(); }
});

test('Testing-mode apps: warning within 1 day of 7 days, AUTHENTICATION REQUIRED after 7 (no network used)', async () => {
  const t = await setup();
  try {
    assert.equal(t.def.refreshTokenMaxAgeDays, 7);
    const { state, code } = await t.signIn();
    await t.svc.completeAuthorization({ state, code });

    t.clock.advance(5 * DAY);
    assert.equal(t.svc.credentialState('google').refreshWarning, false);
    t.clock.advance(1.5 * DAY - 1000); // 6.5 days: inside the last day
    let s = t.svc.credentialState('google');
    assert.equal(s.refreshWarning, true);
    assert.equal(s.connected, true);

    const callsBefore = t.fake.stats.total;
    t.clock.advance(0.5 * DAY + 2000); // past 7 days
    s = t.svc.credentialState('google');
    assert.equal(s.refreshExpired, true);
    assert.equal(s.connected, false);
    await assert.rejects(t.svc.getAccessToken('google'), (e) => e.code === 'AUTH_REQUIRED' && /7 days/.test(e.message));
    assert.equal(t.fake.stats.total, callsBefore, 'no request is made once the weekly sign-in has run out');
    assert.equal(t.svc.credentialState('google').reconnectNeeded, true);
  } finally { await t.done(); }
});

test('a service without refresh tokens needs a new sign-in when the access ends', async () => {
  const t = await setup({ definition: CATALOG.meta, provider: { expiresIn: 120 } });
  try {
    t.fake.behave.issueRefreshToken = false;
    const { state, code } = await t.signIn('meta', ['ads_read']);
    await t.svc.completeAuthorization({ state, code });
    assert.equal(t.svc.credentialState('meta').connected, true);
    t.clock.advance(125_000);
    assert.equal(t.svc.credentialState('meta').connected, false);
    await assert.rejects(t.svc.getAccessToken('meta'), (e) => e.code === 'AUTH_REQUIRED');
    assert.equal(t.svc.credentialState('meta').reconnectNeeded, true);
  } finally { await t.done(); }
});

test('api keys and static tokens are stored in the vault and sent as headers only', async () => {
  const fake = await createLoopbackFakeProvider();
  const tv = makeTempVault();
  try {
    const defs = new Map([['windsor', fake.definition(CATALOG.windsor)], ['whatsapp', fake.definition(CATALOG.whatsapp)], ['metricool', fake.definition(CATALOG.metricool)]]);
    const http = createHttpClient({ transport: fake.transport });
    const svc = createCredentialService({ vault: tv.vault, transport: fake.transport, http, definitions: defs });
    await assert.rejects(svc.getAuthHeaders('windsor'), (e) => e.code === 'AUTH_REQUIRED');
    assert.throws(() => svc.setApiKey('windsor', 'bad key with spaces'), (e) => e.code === 'INVALID_REQUEST');
    assert.throws(() => svc.setApiKey('whatsapp', 'test-key-not-real-0001'), (e) => e.code === 'INVALID_REQUEST'); // wrong kind
    svc.setApiKey('windsor', 'test-key-not-real-0001');
    svc.setStaticToken('whatsapp', 'test-token-not-real-WA000001');
    svc.setStaticToken('metricool', 'test-token-not-real-MC000001');
    assert.deepEqual((await svc.getAuthHeaders('windsor')).headers, { 'x-api-key': 'test-key-not-real-0001' });
    assert.deepEqual((await svc.getAuthHeaders('whatsapp')).headers, { authorization: 'Bearer test-token-not-real-WA000001' });
    assert.deepEqual((await svc.getAuthHeaders('metricool')).headers, { 'x-mc-auth': 'test-token-not-real-MC000001' });
    assert.equal(svc.credentialState('windsor').connected, true);
    assert.equal(readFileSync(tv.file).includes(Buffer.from('test-key-not-real-0001')), false);
    assert.equal((await svc.disconnect('windsor')).revoked, false);
    assert.equal(svc.credentialState('windsor').connected, false);
  } finally { tv.cleanup(); await fake.close(); }
});

test('disconnect tells the service (real request) and forgets the tokens locally', async () => {
  const t = await setup();
  try {
    const { state, code } = await t.signIn();
    await t.svc.completeAuthorization({ state, code });
    const result = await t.svc.disconnect('google');
    assert.equal(result.revoked, true);
    assert.equal(t.fake.stats.revoke, 1);
    assert.equal(t.svc.credentialState('google').connected, false);
    assert.equal(t.tv.vault.has('google', 'tokens'), false);
  } finally { await t.done(); }
});
