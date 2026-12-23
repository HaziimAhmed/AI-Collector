import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runAudienceResearch, validateResearchInput, validateResearchOutput, briefToResearchInput, allFindings } from '../src/intel/research.mjs';
import { IntelError, LEGACY_LABELS, fromLegacyPoint } from '../src/intel/contract.mjs';
import { NOW, input, rawResearch, provider, sources } from './fixtures/intel-synthetic.mjs';
import { readFileSync } from 'node:fs';
import { fromFile } from '../src/modules/audience/answers.js';

const run = (raw, inp = input()) => runAudienceResearch(inp, provider(raw), { now: NOW });
const byId = (doc) => new Map(allFindings(doc).map((f) => [f.id, f]));

test('a good stand-in answer becomes a valid document with the fixed sections', async () => {
  const doc = await run(rawResearch());
  assert.equal(validateResearchOutput(doc, { now: NOW }).errors.length, 0);
  for (const key of ['marketOverview', 'segments', 'painPoints', 'motivations', 'interestsBehaviours',
    'metaTargetingOptions', 'exclusions', 'sources', 'testingRecommendations', 'overall']) assert.ok(doc[key], key);
  assert.equal(doc.rejected.length, 0);
  assert.equal(byId(doc).get('opt-1').label, 'Platform-Verified Option');
  assert.ok(doc.sources.every((s) => s.retrievedAt));
});

test('input is strictly checked, including personal data', () => {
  assert.equal(validateResearchInput(input()).ok, true);
  for (const bad of [{}, { ...input(), extra: 1 }, { ...input(), geography: [] }, { ...input(), product: '  ' },
    { ...input(), context: 'ask a@b.test' }, { ...input(), geography: ['Testville', 5] }, null]) {
    assert.equal(validateResearchInput(bad).ok, false, JSON.stringify(bad));
  }
});

test('structure errors reject the whole answer and list every problem', async () => {
  const raw = rawResearch();
  raw.segments = [];
  raw.overall.confidence = 'certain';
  raw.painPoints[0].extra = true;
  raw.sources[1].url = 'http://not-https.test';
  await assert.rejects(run(raw), (e) => e instanceof IntelError && e.errors.length >= 4);
  await assert.rejects(runAudienceResearch(input(), provider({ ...rawResearch(), surprise: 1 }), { now: NOW }), /unknown fields/);
  await assert.rejects(runAudienceResearch(input(), async () => 'text', { now: NOW }), /no object/);
  await assert.rejects(runAudienceResearch(input(), async () => { throw new Error('boom sk-ant-secret'); }, { now: NOW }), /provider failed/);
  await assert.rejects(runAudienceResearch(input(), null), /provider function/);
  await assert.rejects(runAudienceResearch({}, provider()), /input is not valid/);
});

test('a source dated in the future or missing from the list is rejected', async () => {
  const future = rawResearch();
  future.sources[1].retrievedAt = '2027-01-01T00:00:00Z';
  await assert.rejects(run(future), /future/);
  const dangling = rawResearch();
  dangling.painPoints[0].sourceIds = ['nope'];
  await assert.rejects(run(dangling), /not in the sources list/);
});

test('invented Meta options are never Platform-Verified', async () => {
  const raw = rawResearch();
  raw.metaTargetingOptions[1] = { ...raw.metaTargetingOptions[1], label: 'Platform-Verified Option', status: 'verified', sourceIds: ['s-meta'], confidence: 'high' };
  raw.metaTargetingOptions.push({ ...raw.metaTargetingOptions[0], id: 'opt-9', optionName: 'Made up interest', sourceIds: ['s-web'] });
  raw.metaTargetingOptions.push({ ...raw.metaTargetingOptions[0], id: 'opt-8', optionName: 'Other town', sourceIds: ['s-am'] });
  raw.sources.push({ ...sources()[3], id: 's-am2', country: 'Elsewhere' });
  raw.metaTargetingOptions[4].sourceIds = ['s-am2'];
  const doc = await run(raw);
  const map = byId(doc);
  for (const id of ['opt-2', 'opt-9', 'opt-8']) {
    assert.equal(map.get(id).label, 'Unverified Assumption', id);
    assert.equal(map.get(id).status, 'to-verify-in-ads-manager', id);
    assert.ok(map.get(id).downgraded || id === 'opt-2');
  }
  assert.equal(map.get('opt-1').label, 'Platform-Verified Option'); // seen in Ads Manager for the target country
});

test('a Platform-Verified label outside Meta options, or a Verified Fact without a source, is weakened', async () => {
  const raw = rawResearch();
  raw.painPoints[0] = { ...raw.painPoints[0], label: 'Platform-Verified Option' };
  raw.motivations[0] = { ...raw.motivations[0], label: 'Verified Fact' };
  raw.interestsBehaviours[0] = { ...raw.interestsBehaviours[0], label: 'Research-Based Inference', sourceIds: ['s-brief'] };
  await assert.rejects(run(raw), /needs at least one source/); // structure rule first
  raw.painPoints[0].sourceIds = ['s-meta'];
  raw.motivations[0].sourceIds = ['s-brief'];
  const doc = await run(raw);
  const map = byId(doc);
  assert.equal(map.get('pp-1').label, 'Unverified Assumption');
  assert.equal(map.get('mo-m1').label, 'Verified Fact'); // the brief is a source
  assert.equal(map.get('ib-1').label, 'Unverified Assumption'); // the brief is not public research
  assert.equal(map.get('pp-1').confidence, 'low');
});

test('invented statistics are rejected unless they are a Verified Fact with a source', async () => {
  const raw = rawResearch();
  raw.painPoints.push({ ...raw.painPoints[0], id: 'pp-2', statement: '63% of commuters hate bulky bags.' });
  raw.painPoints.push({ ...raw.painPoints[0], id: 'pp-3', statement: 'Only 2.5 million people ride trains.', label: 'Unverified Assumption', sourceIds: [] });
  raw.marketOverview.findings.push({ ...raw.marketOverview.findings[0], id: 'mo-3', statement: 'The product costs 40 credits.' });
  const doc = await run(raw);
  assert.deepEqual(doc.rejected.map((r) => r.id).sort(), ['pp-2', 'pp-3']);
  assert.ok(byId(doc).has('mo-3'));
  assert.match(doc.warnings.join(' '), /rejected/);
});

test('sensitive traits are rejected, and so is personal data in text', async () => {
  const raw = rawResearch();
  raw.segments.push({ ...raw.segments[1], id: 'seg-3', name: 'Religious group', statement: 'People of a certain religion.' });
  raw.interestsBehaviours.push({ ...raw.interestsBehaviours[0], id: 'ib-2', statement: 'People with a diagnosed condition.' });
  raw.painPoints[0].statement = 'Ask the buyer at jo@example.test or +20 100 123 4567 about bags.';
  const doc = await run(raw);
  assert.deepEqual(doc.rejected.map((r) => r.id).sort(), ['ib-2', 'seg-3']);
  assert.doesNotMatch(JSON.stringify(doc), /jo@example|123 4567/);
});

test('links that are not sources are removed; overall confidence is capped', async () => {
  const raw = rawResearch();
  raw.motivations[0].why = 'See https://evil.test/steal?x=1 for more.';
  raw.overall.confidence = 'high';
  raw.segments[1].label = 'Unverified Assumption';
  raw.painPoints[0] = { ...raw.painPoints[0], label: 'Unverified Assumption', sourceIds: [] };
  raw.marketOverview.findings = raw.marketOverview.findings.map((x) => ({ ...x, label: 'Unverified Assumption', sourceIds: [] }));
  raw.segments[0] = { ...raw.segments[0], label: 'Unverified Assumption', sourceIds: [] };
  const doc = await run(raw);
  assert.doesNotMatch(JSON.stringify(doc), /evil\.test/);
  assert.equal(doc.overall.confidence, 'low');
});

test('a hand-made document that breaks the rules fails validation', async () => {
  const doc = await run(rawResearch());
  const broken = structuredClone(doc);
  broken.metaTargetingOptions[1].label = 'Platform-Verified Option';
  broken.metaTargetingOptions[1].status = 'verified';
  broken.metaTargetingOptions[1].sourceIds = ['s-web'];
  assert.equal(validateResearchOutput(broken, { now: NOW }).ok, false);
  const high = structuredClone(doc);
  high.overall.confidence = 'high';
  const result = validateResearchOutput(high, { now: NOW });
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /cannot be above medium/);
});

test('a special advertising category triggers a warning, not a decision', async () => {
  const doc = await run(rawResearch(), { ...input(), product: 'Invented apartment rental service' });
  assert.match(doc.warnings.join(' '), /restricted advertising category/);
});

test('the answer provider receives a copy, never the real input object', async () => {
  const mine = input();
  let seen;
  await runAudienceResearch(mine, async (copy) => { seen = copy; copy.product = 'changed'; return rawResearch(); }, { now: NOW });
  assert.notEqual(seen, mine);
  assert.equal(mine.product, input().product);
});

test('a project brief becomes research input; old labels never get stronger', () => {
  const brief = fromFile(readFileSync(new URL('../engine/synthetic/brief-a.json', import.meta.url), 'utf8'));
  const converted = briefToResearchInput(brief);
  assert.equal(validateResearchInput(converted).ok, true);
  assert.deepEqual(Object.keys(LEGACY_LABELS).length, 5);
  const sourcesList = [{ id: 'b', kind: 'owner-brief' }, { id: 'w', kind: 'public-web', url: 'https://example.test/x' }];
  const mk = (label, link) => fromLegacyPoint({ id: 'p', statement: 'x', label, confidence: 'high', evidence: { link } }, { sources: sourcesList });
  assert.equal(mk('Your information').label, 'Verified Fact');
  assert.equal(mk('Research finding', 'https://example.test/x').label, 'Research-Based Inference');
  assert.equal(mk('Research finding', 'https://other.test').label, 'Unverified Assumption');
  assert.equal(mk('Verified targeting option', '').downgraded !== undefined, true);
  assert.equal(mk('Needs testing').note, 'needs a real test');
});
