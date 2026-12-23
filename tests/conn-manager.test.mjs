// The connector manager end to end: real sockets to a fake provider on 127.0.0.1,
// a real vault file, a real HTTP client. Plus the proof that the DEFAULT (denied
// transport) makes zero network attempts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createConnectorManager } from '../src/connectors/manager.mjs';
import { createLoopbackFakeProvider } from '../src/connectors/loopback.mjs';
import { createFetchTransport, deniedTransport } from '../src/connectors/http.mjs';
import { createMockAdapters } from '../src/connectors/adapters/mock.mjs';
import { CATALOG, REDIRECT_URI_DEFAULT } from '../src/connectors/catalog.mjs';
import { makeTempVault, makeClock } from '../src/connectors/testing.mjs';

const G = 'https://www.googleapis.com/auth/';
const SECRETS = ['test-client-secret-not-real-01', 'test-key-not-real-0001', 'test-token-not-real-WA000001', 'test-token-not-real-MC000001'];

async function build({ provider } = {}) {
  const fake = await createLoopbackFakeProvider(provider);
  const clock = makeClock(Date.now());
  const tv = makeTempVault({ now: clock.now });
  const audits = [];
  const definitions = Object.values(CATALOG).map((d) => fake.definition(d));
  const manager = createConnectorManager({ vault: tv.vault, transport: fake.transport, definitions, now: clock.now, audit: (action, detail) => audits.push({ action, detail }), httpOptions: { sleep: async () => {} } });
  // The owner's browser: open the sign-in link and bring back the code.
  async function signIn(id, scopes) {
    const { url, state } = manager.beginAuthorization(id, scopes ? { scopes, acknowledgeWriteScopes: true } : {});
    const answer = await (await fetch(url)).json();
    return manager.completeAuthorization({ id, state, code: answer.code });
  }
  return { fake, clock, tv, manager, audits, signIn, done: async () => { tv.cleanup(); await fake.close(); } };
}

const codeOf = (promise) => promise.then(() => 'no error', (e) => e.code);

test('DEFAULT: the denied transport makes zero network attempts (counter, global fetch and a tripwire server)', async () => {
  const tripwire = await createLoopbackFakeProvider();
  const realFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (...a) => { fetchCalls += 1; return realFetch(...a); };
  const tv = makeTempVault();
  try {
    const before = deniedTransport.attempts;
    const manager = createConnectorManager({ vault: tv.vault }); // no transport given: the default
    assert.equal(manager.transportKind, 'denied');
    manager.setApiKey('windsor', 'test-key-not-real-0001');
    manager.setStaticToken('whatsapp', 'test-token-not-real-WA000001');
    const health = await manager.health('windsor');
    assert.equal(health.ok, false);
    assert.equal(health.checked, false);
    assert.match(health.reason, /switched off/);
    await manager.health('google');
    assert.equal(await codeOf(manager.call('windsor', 'data-query', { params: { connector: 'all' } })), 'BLOCKED');
    assert.equal(await codeOf(manager.call('whatsapp', 'templates-read', { params: { wabaId: '1' } })), 'BLOCKED');
    assert.equal(await codeOf(manager.call('google', 'drive-list-files')), 'AUTH_REQUIRED');
    await manager.disconnect('windsor');
    assert.equal(manager.list().length, 7);
    assert.equal(deniedTransport.attempts, before, 'the denied transport was never even asked');
    assert.equal(fetchCalls, 0);
    assert.equal(tripwire.stats.total, 0);
    // with a key saved but no real check possible the honest status is PARTIAL, never LIVE
    manager.setApiKey('windsor', 'test-key-not-real-0001');
    await manager.health('windsor');
    assert.equal(manager.status('windsor').status, 'PARTIAL');
  } finally { globalThis.fetch = realFetch; tv.cleanup(); await tripwire.close(); }
});

test('with nothing set up, the seven services show honest starting statuses', async () => {
  const tv = makeTempVault();
  try {
    const manager = createConnectorManager({ vault: tv.vault });
    const byId = Object.fromEntries(manager.list().map((s) => [s.id, s.status]));
    assert.deepEqual(byId, {
      google: 'AUTHENTICATION REQUIRED', meta: 'AUTHENTICATION REQUIRED', windsor: 'AUTHENTICATION REQUIRED', canva: 'AUTHENTICATION REQUIRED',
      metricool: 'BLOCKED', tiktok: 'BLOCKED', whatsapp: 'AUTHENTICATION REQUIRED',
    });
    assert.equal(Object.values(byId).includes('LIVE'), false);
    const d = manager.describe('tiktok');
    assert.match(d.ownerSteps.join(' '), /COMPANY/);
    assert.equal(d.credentials.connected, false);
  } finally { tv.cleanup(); }
});

test('full Google flow: read-only default scopes, sign-in, call, health -> MOCK because the check was loopback', async () => {
  const t = await build();
  try {
    t.manager.setClientCredentials('google', { clientId: 'test-client-id-not-real', clientSecret: 'test-client-secret-not-real-01' });
    const { url } = t.manager.beginAuthorization('google');
    assert.deepEqual(new URL(url).searchParams.get('scope').split(' ').sort(), [`${G}drive.metadata.readonly`, `${G}spreadsheets.readonly`]);
    await t.signIn('google');
    assert.equal(t.manager.credentialState('google').connected, true);

    const reply = await t.manager.call('google', 'drive-list-files', { query: { pageSize: 1 } });
    assert.equal(reply.data.ok, true);
    assert.equal(reply.mock, false);
    assert.equal(reply.transportKind, 'loopback');
    assert.match(t.fake.seen.lastApiHeaders.authorization, /^Bearer fake-access-/);
    assert.match(t.fake.seen.lastApiUrl, /^\/api\/drive\/v3\/files\?pageSize=1$/);
    assert.equal(t.fake.seen.lastApiUrl.includes('access_token'), false);

    await t.manager.call('google', 'sheets-read', { params: { spreadsheetId: 'sheet 1', range: 'A1:B2' } });
    assert.equal(t.fake.seen.lastApiUrl, '/api/v4/spreadsheets/sheet%201/values/A1%3AB2');
    assert.equal(await codeOf(t.manager.call('google', 'sheets-read', { params: {} })), 'INVALID_REQUEST');

    const health = await t.manager.health('google');
    assert.equal(health.ok, true);
    assert.equal(health.checked, true);
    assert.equal(health.transportKind, 'loopback');
    const s = t.manager.status('google');
    assert.equal(s.status, 'MOCK');
    assert.notEqual(s.status, 'LIVE');
  } finally { await t.done(); }
});

test('a 401 makes the manager refresh once and retry once; then it works', async () => {
  const t = await build();
  try {
    t.manager.setClientCredentials('google', { clientId: 'test-client-id-not-real', clientSecret: 'test-client-secret-not-real-01' });
    await t.signIn('google');
    await t.manager.call('google', 'drive-list-files');
    const refreshBefore = t.fake.stats.refresh;
    t.fake.invalidateAccessTokens(); // the service forgot our token although our clock says it is fine
    const apiBefore = t.fake.stats.api;
    const reply = await t.manager.call('google', 'drive-list-files');
    assert.equal(reply.data.ok, true);
    assert.equal(t.fake.stats.refresh, refreshBefore + 1);
    assert.equal(t.fake.stats.api, apiBefore + 2, 'one rejected call and one retry');
  } finally { await t.done(); }
});

test('if the refresh is rejected too, the answer is AUTH_REQUIRED and a reconnect is planned', async () => {
  const t = await build();
  try {
    t.manager.setClientCredentials('google', { clientId: 'test-client-id-not-real', clientSecret: 'test-client-secret-not-real-01' });
    await t.signIn('google');
    t.fake.invalidateAccessTokens();
    t.fake.invalidateRefreshTokens();
    assert.equal(await codeOf(t.manager.call('google', 'drive-list-files')), 'AUTH_REQUIRED');
    const plan = t.manager.reconnectPlan('google');
    assert.equal(plan.needed, true);
    assert.match(plan.steps.join(' '), /Reconnect/);
    assert.match(plan.warnings.join(' '), /7 days/);
    assert.equal(t.manager.status('google').status, 'AUTHENTICATION REQUIRED');
  } finally { await t.done(); }
});

test('a persistent 401 retries only once (no loop)', async () => {
  const t = await build();
  try {
    t.manager.setApiKey('windsor', 'wrong-key-not-real-9999');
    const before = t.fake.stats.api;
    assert.equal(await codeOf(t.manager.call('windsor', 'data-query', { params: { connector: 'all' } })), 'AUTH_REQUIRED');
    assert.equal(t.fake.stats.api, before + 1);
  } finally { await t.done(); }
});

test('ten concurrent calls with an ending token cause ONE refresh', async () => {
  const t = await build();
  try {
    t.manager.setClientCredentials('google', { clientId: 'test-client-id-not-real', clientSecret: 'test-client-secret-not-real-01' });
    await t.signIn('google');
    t.clock.advance(3600_000 - 30_000);
    t.fake.behave.slowMs = 40;
    const before = t.fake.stats.refresh;
    const replies = await Promise.all(Array.from({ length: 10 }, () => t.manager.call('google', 'drive-list-files')));
    assert.equal(replies.every((r) => r.data.ok), true);
    assert.equal(t.fake.stats.refresh, before + 1);
  } finally { await t.done(); }
});

test('scopes: unknown scopes are refused, write scopes need an acknowledgement, missing scopes stop the call before any request', async () => {
  const t = await build();
  try {
    t.manager.setClientCredentials('meta', { clientId: 'test-app-id-not-real', clientSecret: 'test-app-secret-not-real-01' });
    assert.throws(() => t.manager.beginAuthorization('meta', { scopes: ['made_up_scope'] }), (e) => e.code === 'INVALID_REQUEST');
    assert.throws(() => t.manager.beginAuthorization('meta', { scopes: ['ads_read', 'ads_management'] }), (e) => e.code === 'FORBIDDEN_SCOPE');
    const ok = t.manager.beginAuthorization('meta', { scopes: ['ads_read', 'ads_management'], acknowledgeWriteScopes: true });
    assert.match(ok.url, /ads_management/);
    assert.throws(() => t.manager.beginAuthorization('windsor'), (e) => e.code === 'INVALID_REQUEST'); // api-key service has no sign-in page

    t.manager.setClientCredentials('google', { clientId: 'test-client-id-not-real', clientSecret: 'test-client-secret-not-real-01' });
    await t.signIn('google'); // default scopes only: no Gmail
    const apiBefore = t.fake.stats.api;
    assert.equal(await codeOf(t.manager.call('google', 'gmail-read-messages')), 'FORBIDDEN_SCOPE');
    assert.equal(t.fake.stats.api, apiBefore);
    // asking for Gmail explicitly adds it
    await t.signIn('google', [`${G}spreadsheets.readonly`, `${G}drive.metadata.readonly`, `${G}gmail.readonly`]);
    assert.equal((await t.manager.call('google', 'gmail-read-messages')).data.ok, true);
  } finally { await t.done(); }
});

test('Meta writes, publishing and spending are BLOCKED and send no request, even when signed in', async () => {
  const t = await build();
  try {
    t.manager.setClientCredentials('meta', { clientId: 'test-app-id-not-real', clientSecret: 'test-app-secret-not-real-01' });
    await t.signIn('meta', ['ads_read', 'ads_management']);
    const before = t.fake.stats.api;
    for (const id of ['create-campaign', 'create-ad', 'publish-ad', 'activate-campaign', 'pause-campaign', 'edit-budget', 'spend-budget', 'publish-page-post']) {
      assert.equal(await codeOf(t.manager.call('meta', id, { ownerApproved: true, body: { daily_budget: 1 } })), 'BLOCKED', id);
    }
    assert.equal(t.fake.stats.api, before);
    assert.equal((await t.manager.call('meta', 'ads-account-list')).data.ok, true); // reading works
    assert.equal(t.manager.status('meta').status, 'PARTIAL'); // not checked yet
    await t.manager.health('meta');
    assert.equal(t.manager.status('meta').status, 'MOCK'); // a loopback check is never LIVE (and a real one would still be PARTIAL: writes are blocked)
  } finally { await t.done(); }
});

test('plans and approvals: Metricool and Canva autofill -> PLAN_REQUIRED, TikTok -> BLOCKED, until the owner confirms', async () => {
  const t = await build();
  try {
    assert.equal(await codeOf(t.manager.call('metricool', 'brands-list')), 'PLAN_REQUIRED');
    assert.equal(await codeOf(t.manager.call('canva', 'autofill', { ownerApproved: true })), 'PLAN_REQUIRED');
    assert.equal(await codeOf(t.manager.call('tiktok', 'user-info')), 'BLOCKED');
    assert.throws(() => t.manager.beginAuthorization('tiktok'), (e) => e.code === 'BLOCKED');
    assert.throws(() => t.manager.setConfirmation('metricool', 'made_up', true), (e) => e.code === 'INVALID_REQUEST');

    t.manager.setConfirmation('metricool', 'metricoolAdvancedPlan', true);
    t.manager.setStaticToken('metricool', 'test-token-not-real-MC000001');
    t.fake.acceptToken('test-token-not-real-MC000001');
    assert.equal((await t.manager.call('metricool', 'brands-list')).data.ok, true);
    assert.equal(t.fake.seen.lastApiHeaders['x-mc-auth'], 'test-token-not-real-MC000001');
    // writing still needs the owner's approval for that exact action
    assert.equal(await codeOf(t.manager.call('metricool', 'schedule-post', { body: { text: 'hi' } })), 'BLOCKED');
  } finally { await t.done(); }
});

test('WhatsApp: sending needs the owner approval for that exact message; inbound is BLOCKED', async () => {
  const t = await build();
  try {
    t.manager.setStaticToken('whatsapp', 'test-token-not-real-WA000001');
    t.fake.acceptToken('test-token-not-real-WA000001');
    const before = t.fake.stats.api;
    const request = { params: { phoneNumberId: '1234' }, body: { to: 'x', type: 'text', text: { body: 'test' } } };
    assert.equal(await codeOf(t.manager.call('whatsapp', 'send-message', request)), 'BLOCKED');
    assert.equal(t.fake.stats.api, before, 'no request without approval');
    const sent = await t.manager.call('whatsapp', 'send-message', { ...request, ownerApproved: true });
    assert.equal(sent.data.method, 'POST');
    assert.equal(JSON.parse(t.fake.seen.lastApiBody).text.body, 'test');
    assert.equal(t.fake.seen.lastApiHeaders.authorization, 'Bearer test-token-not-real-WA000001');
    assert.equal(await codeOf(t.manager.call('whatsapp', 'inbound-webhook', {})), 'BLOCKED');
    assert.equal(t.manager.describe('whatsapp').capabilities.find((c) => c.id === 'inbound-webhook').available, false);
  } finally { await t.done(); }
});

test('Windsor: the api key goes in a header, never in the address', async () => {
  const t = await build();
  try {
    t.manager.setApiKey('windsor', 'test-key-not-real-0001');
    const r = await t.manager.call('windsor', 'data-query', { params: { connector: 'all' }, query: { fields: 'date' } });
    assert.equal(r.data.ok, true);
    assert.equal(t.fake.seen.lastApiHeaders['x-api-key'], 'test-key-not-real-0001');
    assert.equal(t.fake.seen.lastApiUrl.includes('test-key'), false);
    assert.equal(t.fake.seen.lastApiUrl.includes('api_key'), false);
    const h = await t.manager.health('windsor');
    assert.equal(h.ok, true);
  } finally { await t.done(); }
});

test('the audit callback never receives a secret, and errors carry none either', async () => {
  const t = await build();
  try {
    t.manager.setClientCredentials('google', { clientId: 'test-client-id-not-real', clientSecret: 'test-client-secret-not-real-01' });
    const { url, state } = t.manager.beginAuthorization('google');
    const answer = await (await fetch(url)).json();
    await t.manager.completeAuthorization({ id: 'google', state, code: answer.code });
    t.manager.setApiKey('windsor', 'test-key-not-real-0001');
    t.manager.setStaticToken('whatsapp', 'test-token-not-real-WA000001');
    const access = JSON.parse(t.tv.vault.get('google', 'tokens').reveal());
    await t.manager.call('google', 'drive-list-files');
    t.fake.behave.serverError = 5;
    let message = '';
    try { await t.manager.call('windsor', 'data-query', { params: { connector: 'all' } }); } catch (e) { message = `${e.message} ${e.stack}`; }
    await t.manager.health('google');
    await t.manager.disconnect('google');

    const everything = JSON.stringify(t.audits);
    for (const secret of [...SECRETS, access.accessToken, access.refreshToken, answer.code, t.fake.seen.tokenForms[0].code_verifier]) {
      assert.equal(everything.includes(secret), false, 'audit leaked a secret');
      assert.equal(message.includes(secret), false, 'error leaked a secret');
    }
    assert.ok(t.audits.some((a) => a.action === 'call' && a.detail.capability === 'drive-list-files'));
    assert.ok(t.audits.some((a) => a.action === 'begin-authorization'));
    assert.ok(t.audits.some((a) => a.action === 'disconnect'));
  } finally { await t.done(); }
});

test('mock adapters give labelled sample data, status MOCK, and use no network', async () => {
  const tv = makeTempVault();
  const tripwire = await createLoopbackFakeProvider();
  try {
    const manager = createConnectorManager({ vault: tv.vault, adapters: createMockAdapters(CATALOG) });
    const reply = await manager.call('google', 'sheets-read', { params: { spreadsheetId: 'x', range: 'A1' } });
    assert.equal(reply.mock, true);
    assert.match(reply.label, /MOCK/);
    assert.equal(manager.status('google').status, 'MOCK');
    assert.equal((await manager.health('meta')).transportKind, 'mock');
    assert.equal(manager.status('meta').status, 'MOCK');
    // blocked rules still apply to mock data
    assert.equal(await codeOf(manager.call('meta', 'publish-ad')), 'BLOCKED');
    assert.equal(manager.status('tiktok').status, 'BLOCKED');
    assert.equal(tripwire.stats.total, 0);
  } finally { tv.cleanup(); await tripwire.close(); }
});

test('a definition that points at http://127.0.0.1 is refused unless the transport is the loopback test transport', async () => {
  const fake = await createLoopbackFakeProvider();
  const tv = makeTempVault();
  try {
    const def = fake.definition(CATALOG.windsor);
    assert.throws(() => createConnectorManager({ vault: tv.vault, transport: createFetchTransport(), definitions: [def] }), /https/);
    assert.throws(() => createConnectorManager({ vault: tv.vault, definitions: [def] }), /https/);
    assert.doesNotThrow(() => createConnectorManager({ vault: tv.vault, transport: fake.transport, definitions: [def] }));
  } finally { tv.cleanup(); await fake.close(); }
});

test('the redirect address given to owners matches what the manager uses', async () => {
  const t = await build();
  try {
    t.manager.setClientCredentials('canva', { clientId: 'test-client-id-not-real', clientSecret: 'test-client-secret-not-real-01' });
    const { url } = t.manager.beginAuthorization('canva');
    assert.equal(new URL(url).searchParams.get('redirect_uri'), REDIRECT_URI_DEFAULT);
    assert.equal(t.manager.describe('canva').redirectUri, REDIRECT_URI_DEFAULT);
  } finally { await t.done(); }
});
