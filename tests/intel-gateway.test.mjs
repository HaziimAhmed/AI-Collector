// The research gateway, tried with stand-in services only. Nothing real is called.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGateway, buildOutbound, resolveLimits, HARD_LIMITS, MAX_OUTBOUND_CHARS } from '../src/intel/gateway.mjs';
import { runAudienceResearch } from '../src/intel/research.mjs';
import { runPipeline } from '../src/intel/pipeline.mjs';
import { NOW, input, rawResearch } from './fixtures/intel-synthetic.mjs';

const yes = async () => true;
const usage = (extra = {}) => ({ costUsd: 0.1, searches: 2, tokens: 5000, ...extra });
const provided = () => {
  const raw = rawResearch();
  raw.sources = raw.sources.filter((s) => s.kind !== 'ads-manager'); // only the owner can supply these
  const seen = raw.sources.filter((s) => s.url).map((s) => ({ url: s.url, retrievedAt: '2026-12-11T11:00:00.000Z' }));
  return { raw, seen };
};
const service = (make = provided, calls = []) => async (request) => {
  calls.push(request);
  return { ...make(), usage: usage() };
};
const gateway = (transport, options = {}) => createGateway({ transport, approve: yes, now: () => NOW, ...options });
const rejects = (promise, pattern) => assert.rejects(promise, (error) => pattern.test(error.message));

test('only the five brief fields are sent, as plain text', () => {
  const sent = buildOutbound({ ...input(), context: 'About small bags.' });
  assert.deepEqual(Object.keys(sent).sort(), ['context', 'geography', 'market', 'objective', 'product']);
  assert.throws(() => buildOutbound({ ...input(), leads: [{ name: 'x' }] }), /not valid|unknown/i);
  assert.throws(() => buildOutbound({ ...input(), context: 'x'.repeat(MAX_OUTBOUND_CHARS) }), /not valid|too long/i);
});

test('personal data and credentials in the brief stop the call before anything is sent', async () => {
  for (const bad of ['mail me at a@b.org', 'call +20 100 123 4567', 'key sk-ant-api03-INVENTED-TEST-VALUE-0000', 'see C:\\Users\\someone\\x']) {
    const calls = [];
    await rejects(gateway(service(provided, calls))({ ...input(), context: bad }), /Remove it|not valid/);
    assert.equal(calls.length, 0, bad);
  }
});

test('nothing is sent without approval of that exact text', async () => {
  for (const approve of [undefined, async () => false, async () => 'approve', async () => { throw new Error('closed'); }]) {
    const calls = [];
    const g = createGateway({ transport: service(provided, calls), approve, now: () => NOW });
    await assert.rejects(g(input()));
    assert.equal(calls.length, 0);
  }
  let shown;
  const calls = [];
  await createGateway({ transport: service(provided, calls), approve: async (what) => { shown = what; return true; }, now: () => NOW })(input());
  assert.deepEqual(shown.outbound, JSON.parse(calls[0].message));
  assert.ok(shown.limits.maxCostUsd > 0);
});

test('limits must be real numbers within the hard ceilings', () => {
  assert.throws(() => resolveLimits({ maxCostUsd: 0 }), /above 0/);
  assert.throws(() => resolveLimits({ maxCostUsd: HARD_LIMITS.maxCostUsd + 1 }), /at most/);
  assert.throws(() => resolveLimits({ maxCostUsd: Infinity }), /above 0/);
  assert.throws(() => resolveLimits({ unlimited: 1 }), /Unknown limit/);
  assert.equal(resolveLimits({ maxSearches: 2 }).maxSearches, 2);
});

test('a call is made once, with a time limit, and the call limit holds', async () => {
  const calls = [];
  const g = gateway(service(provided, calls));
  await g(input());
  assert.equal(calls.length, 1);
  assert.ok(calls[0].signal instanceof AbortSignal && calls[0].limits.timeoutMs > 0);
  await rejects(g(input()), /call limit/);
  assert.equal(calls.length, 1);
});

test('a service that is too slow is stopped, and its cost is booked at the most it could be', async () => {
  const slow = (request) => new Promise((resolve, reject) => request.signal.addEventListener('abort', () => reject(new Error('aborted'))));
  const g = createGateway({ transport: slow, approve: yes, limits: { timeoutMs: 20, maxCostUsd: 0.3 }, now: () => NOW });
  await rejects(g(input()), /research service failed/);
  assert.equal(g.totals().costUsd, 0.3);
});

test('a failing service gives a message with no credential or folder in it', async () => {
  const boom = async () => { throw new Error('denied sk-ant-api03-INVENTED-TEST-VALUE-0000 at C:\\Users\\someone\\x'); };
  const g = createGateway({ transport: boom, approve: yes, now: () => NOW });
  await assert.rejects(g(input()), (error) => !/INVENTED|someone/.test(error.message) && /failed/.test(error.message));
});

test('missing or over-limit usage discards the result', async () => {
  for (const bad of [undefined, {}, { costUsd: 'x', searches: 1, tokens: 1 }, usage({ costUsd: 9 }), usage({ searches: 99 }), usage({ tokens: 10 ** 7 })]) {
    const g = gateway(async () => ({ ...provided(), usage: bad }));
    await assert.rejects(g(input()), /usage|limit/);
  }
});

test('unknown fields, non-objects and non-JSON are refused', async () => {
  for (const raw of ['text', null, [1]]) {
    await assert.rejects(gateway(async () => ({ raw, seen: [], usage: usage() }))(input()), /no object/);
  }
  await rejects(gateway(async () => ({ ...provided(), seen: undefined, usage: usage() }))(input()), /which pages/);
  const extra = await gateway(async () => ({ ...provided(), usage: usage() }))(input());
  await rejects(runAudienceResearch(input(), async () => ({ ...extra, secretNote: 'x' }), { now: NOW }), /unknown fields/);
});

test('sources the service did not open are removed and their claims weakened', async () => {
  const make = () => { const p = provided(); p.seen = p.seen.filter((x) => !/example/.test(x.url) || false).slice(0, 0); return p; };
  const raw = await gateway(async () => ({ ...make(), usage: usage() }))(input());
  assert.ok(raw.sources.every((s) => s.kind === 'owner-brief'));
  const weakened = [...raw.segments, ...raw.painPoints].filter((f) => f.downgraded);
  assert.ok(weakened.length > 0 && weakened.every((f) => f.label === 'Unverified Assumption' && f.confidence === 'low'));
  const doc = await runAudienceResearch(input(), async () => raw, { now: NOW });
  assert.ok(doc.metaTargetingOptions.every((o) => o.label !== 'Platform-Verified Option' || o.status !== 'verified'));
});

test('the time of each source comes from the call record, not from the service', async () => {
  const p = provided();
  p.raw.sources.find((s) => s.url).retrievedAt = '2020-01-01T00:00:00.000Z';
  const doc = await gateway(async () => ({ ...p, usage: usage() }))(input());
  assert.ok(doc.sources.filter((s) => s.url).every((s) => s.retrievedAt === '2026-12-11T11:00:00.000Z'));
});

test('a service cannot supply Ads Manager checks or fake an official Meta page', async () => {
  const withAdsManager = { raw: rawResearch(), seen: [], usage: usage() };
  await rejects(gateway(async () => withAdsManager)(input()), /Ads Manager/);
  const p = provided();
  const meta = p.raw.sources.find((s) => s.kind === 'official-meta');
  meta.url = 'https://facebook.com.evil.example/business/help';
  p.seen = [{ url: meta.url, retrievedAt: '2026-12-11T11:00:00.000Z' }];
  const doc = await gateway(async () => ({ ...p, usage: usage() }))(input());
  assert.ok(!doc.sources.some((s) => s.kind === 'official-meta'));
});

test('the whole pipeline runs through the gateway and holds nothing between runs', async () => {
  const calls = [];
  const g1 = gateway(service(provided, calls));
  const first = await runPipeline({ input: input(), provider: g1 }, { now: NOW });
  assert.equal(first.ok, true, JSON.stringify(first.errors));
  const other = { ...input(), product: 'A different invented product' };
  const second = await runPipeline({ input: other, provider: gateway(service(provided, calls)) }, { now: NOW });
  assert.equal(calls.length, 2);
  assert.ok(!calls[1].message.includes(input().product));
  assert.ok(!JSON.stringify(calls[1]).includes('segments'));
  assert.equal(second.ok, true);
  assert.deepEqual(Object.keys(g1.totals()).sort(), ['calls', 'costUsd', 'searches', 'tokens']);
});

test('the gateway code reads no files, opens no connections and keeps no research data', () => {
  const code = readFileSync(new URL('../src/intel/gateway.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(code, /node:(fs|net|http|https|child_process|os|dns|tls)|\bfetch\s*\(|WebSocket|process\.env|console\./);
  assert.doesNotMatch(code, /approvedStage|api[_-]?key|ANTHROPIC|sk-ant/i);
});
