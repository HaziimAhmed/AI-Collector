import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runAudienceResearch } from '../src/intel/research.mjs';
import { proposeAudienceTests, validateAudiencePlan } from '../src/intel/meta-tests.mjs';
import { analyzeCompetitors, validateCompetitorInput } from '../src/intel/competitors.mjs';
import { IntelError } from '../src/intel/contract.mjs';
import { NOW, input, rawResearch, provider, competitorInput } from './fixtures/intel-synthetic.mjs';

const research = () => runAudienceResearch(input(), provider(rawResearch()), { now: NOW });

test('audience test proposals link segments to options and stay proposals', async () => {
  const plan = proposeAudienceTests(await research(), { targetCost: 100, now: NOW });
  assert.equal(plan.adSets.length, 2);
  const [commuters, gifts] = plan.adSets;
  assert.deepEqual(commuters.options.map((o) => o.name).sort(), ['Testville', 'Travel accessories']);
  assert.equal(commuters.readyToBuild, true);
  assert.equal(gifts.readyToBuild, false);
  assert.match(gifts.blockers.join(' '), /Check "Commuting"/);
  const lonely = rawResearch();
  lonely.metaTargetingOptions.splice(1, 1);
  const plan2 = proposeAudienceTests(await runAudienceResearch(input(), provider(lonely), { now: NOW }), { now: NOW });
  assert.match(plan2.adSets[1].blockers.join(' '), /No targeting option is linked/);
  for (const a of plan.adSets) {
    assert.equal(a.status, 'proposal');
    assert.equal(a.requiresOwnerApproval, true);
    assert.equal(a.ownerApproval, null);
    assert.equal(a.minimumSpendBeforeJudging, 200); // LIMITS.fixSpend (2) x target
  }
  assert.ok(plan.approval.neverDoneByThisSystem.includes('spend'));
  assert.equal(validateAudiencePlan(plan).ok, true);
});

test('an unverified option blocks "ready to build"; no target gives no numbers', async () => {
  const raw = rawResearch();
  raw.metaTargetingOptions[1].segmentIds = ['seg-1', 'seg-2'];
  const plan = proposeAudienceTests(await runAudienceResearch(input(), provider(raw), { now: NOW }), { now: NOW });
  assert.equal(plan.adSets[0].readyToBuild, false);
  assert.match(plan.adSets[0].blockers[0], /Check "Commuting"/);
  assert.equal(plan.adSets[0].minimumSpendBeforeJudging, null);
  assert.match(plan.warnings.join(' '), /No target cost/);
});

test('proposals reject bad options and invalid research', async () => {
  const doc = await research();
  for (const bad of [{ maxAdSets: 0 }, { maxAdSets: 7 }, { targetCost: -1 }, { targetCost: NaN }]) {
    assert.throws(() => proposeAudienceTests(doc, { ...bad, now: NOW }), IntelError);
  }
  const broken = structuredClone(doc);
  broken.segments = [];
  assert.throws(() => proposeAudienceTests(broken, { now: NOW }), /not valid/);
  assert.equal(proposeAudienceTests(doc, { maxAdSets: 1, now: NOW }).adSets.length, 1);
  assert.match(proposeAudienceTests(doc, { maxAdSets: 1, now: NOW }).warnings.join(' '), /not proposed/);
});

test('ad sets that share most options are flagged as competing', async () => {
  const raw = rawResearch();
  raw.metaTargetingOptions[0].segmentIds = ['seg-1', 'seg-2'];
  const plan = proposeAudienceTests(await runAudienceResearch(input(), provider(raw), { now: NOW }), { now: NOW });
  assert.match(plan.warnings.join(' '), /share \d+% of their options/);
});

test('a plan that carries an approval or a ready-but-unverified set fails validation', async () => {
  const plan = proposeAudienceTests(await research(), { now: NOW });
  const a = structuredClone(plan); a.adSets[0].ownerApproval = 'yes';
  const b = structuredClone(plan); b.adSets[0].status = 'active';
  const c = structuredClone(plan); c.adSets[1].readyToBuild = true;
  for (const bad of [a, b, c]) assert.equal(validateAudiencePlan(bad).ok, false);
});

test('competitor analysis groups only sourced observations by theme', () => {
  const out = analyzeCompetitors(competitorInput(), { now: NOW });
  assert.equal(out.coverage, 'partial');
  assert.deepEqual(out.sharedThemes, [{ theme: 'price', competitors: ['Rival One', 'Rival Two'] }]);
  assert.deepEqual(out.unclaimedOwnThemes, ['portability', 'gift idea']);
  assert.ok(!out.themes.some((t) => t.theme === 'students')); // an assumption is not evidence
  assert.match(out.warnings.join(' '), /not proof/);
});

test('competitor analysis invents nothing: no input, no output; numbers need a source', () => {
  const empty = analyzeCompetitors({ sources: [], ownThemes: ['price'], competitors: [] }, { now: NOW });
  assert.equal(empty.coverage, 'none');
  assert.deepEqual(empty.themes, []);
  assert.match(empty.warnings.join(' '), /nothing was invented/);
  const data = competitorInput();
  data.competitors[0].observations.push({ id: 'x', statement: 'They spend 40% more on ads.', theme: 'spend', label: 'Research-Based Inference', confidence: 'high', sourceIds: ['c-lib'] });
  data.competitors[1].observations.push({ id: 'y', statement: 'Seems premium.', theme: 'premium', label: 'Research-Based Inference', confidence: 'high', sourceIds: [] });
  data.competitors[1].observations.push({ id: 'z', statement: 'Official option.', theme: 'tools', label: 'Platform-Verified Option', confidence: 'high', sourceIds: ['c-web'] });
  const out = analyzeCompetitors(data, { now: NOW });
  assert.deepEqual(out.rejected.map((r) => r.id), ['x']);
  const rival2 = out.competitors[1].observations;
  assert.equal(rival2.find((o) => o.id === 'y').label, 'Unverified Assumption');
  assert.equal(rival2.find((o) => o.id === 'z').label, 'Unverified Assumption');
});

test('competitor input is strictly validated', () => {
  const bad = competitorInput();
  bad.competitors[0].observations[0].sourceIds = ['nope'];
  bad.competitors.push({ name: 'Rival One', observations: [] });
  bad.sources[0].kind = 'ads-manager';
  const result = validateCompetitorInput(bad, { now: NOW });
  assert.equal(result.ok, false);
  assert.ok(result.errors.length >= 3);
  assert.throws(() => analyzeCompetitors({}, { now: NOW }), IntelError);
  assert.equal(validateCompetitorInput(null).ok, false);
});

test('links outside the sources are removed from competitor notes', () => {
  const data = competitorInput();
  data.competitors[0].observations[0].statement = 'Ad stresses price, see https://evil.test/x and mail me a@b.test';
  const out = analyzeCompetitors(data, { now: NOW });
  assert.doesNotMatch(JSON.stringify(out), /evil\.test|a@b\.test/);
});
