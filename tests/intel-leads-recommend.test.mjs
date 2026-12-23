import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeLeadQuality, validateLeadInput, wilson } from '../src/intel/leads.mjs';
import { buildRecommendations } from '../src/intel/recommend.mjs';
import { runAudienceResearch } from '../src/intel/research.mjs';
import { proposeAudienceTests } from '../src/intel/meta-tests.mjs';
import { IntelError } from '../src/intel/contract.mjs';
import { NOW, input, rawResearch, provider, makeLeads, adRow } from './fixtures/intel-synthetic.mjs';

const leadData = () => ({
  leads: [...makeLeads('Good set', 60, 45), ...makeLeads('Poor set', 60, 6), ...makeLeads('Small set', 8, 4)],
  spend: [{ adSet: 'Good set', amount: 900 }, { adSet: 'Poor set', amount: 600 }],
});

test('the interval is the Wilson interval and is empty without data', () => {
  const [low, high] = wilson(45, 60);
  assert.ok(low > 0.62 && low < 0.64 && high > 0.84 && high < 0.86, `${low} ${high}`);
  assert.equal(wilson(0, 0), null);
  assert.deepEqual(wilson(0, 10)[0], 0);
});

test('lead quality: rates with uncertainty, verdicts only with enough data', () => {
  const out = analyzeLeadQuality(leadData(), { now: NOW });
  const by = Object.fromEntries(out.adSets.map((s) => [s.adSet, s]));
  assert.equal(by['Good set'].qualifiedRate, 0.75);
  assert.equal(by['Good set'].verdict, 'above-average');
  assert.equal(by['Poor set'].verdict, 'below-average');
  assert.equal(by['Small set'].verdict, 'not-enough-data');
  assert.equal(by['Small set'].sufficient, false);
  assert.equal(by['Good set'].costPerQualified, 20); // 900 / 45
  assert.equal(by['Small set'].costPerQualified, null);
  assert.match(out.warnings.join(' '), /Small set/);
  assert.equal(out.overall.total, 128);
});

test('lead quality: personal data and bad records are refused', () => {
  const base = leadData();
  const bad = (change) => ({ ...base, leads: [change(structuredClone(base.leads[0])), ...base.leads.slice(1)] });
  for (const change of [
    (l) => ({ ...l, id: 'jo@example.test' }),
    (l) => ({ ...l, id: '+20 100 123 4567' }),
    (l) => ({ ...l, id: '01012345678' }), // a phone number used as the id
    (l) => ({ ...l, id: 'HS-998877665544' }), // a long number inside the id
    (l) => ({ ...l, name: 'Jo' }),
    (l) => ({ ...l, phone: '1' }),
    (l) => ({ ...l, adSet: 'call 0100 123 4567 now' }),
    (l) => ({ ...l, outcome: 'maybe' }),
    (l) => ({ ...l, receivedAt: '2027-05-01T00:00:00Z' }),
    (l) => ({ ...l, answers: { ...l.answers, note: 'free text' } }),
    (l) => ({ ...l, answers: { ...l.answers, budgetFit: 'rich' } }),
    (l) => ({ ...l, id: base.leads[1].id }),
  ]) assert.equal(validateLeadInput(bad(change), { now: NOW }).ok, false, change.toString());
  assert.throws(() => analyzeLeadQuality({ leads: 'x' }, { now: NOW }), IntelError);
  assert.equal(analyzeLeadQuality({ leads: [] }, { now: NOW }).warnings[0], 'No leads were supplied.');
});

test('recommendations: Keep/Fix/Stop come from the existing ad rules', () => {
  const out = buildRecommendations({
    targetCost: 100,
    adRows: [adRow('Good set', 500, 5), adRow('Dead set', 250, null), adRow('Slow set', 100, 1)],
  }, { now: NOW });
  const types = Object.fromEntries(out.recommendations.filter((r) => r.basis.length).map((r) => [r.subject, r.type]));
  assert.deepEqual(types, { 'Good set': 'keep', 'Dead set': 'stop', 'Slow set': 'wait' });
  assert.equal(out.recommendations[0].type, 'stop'); // most urgent first
  for (const r of out.recommendations) {
    assert.equal(r.requiresOwnerApproval, true);
    assert.equal(r.ownerApproval, null);
    assert.equal(r.isAdvice, true);
    assert.equal(r.label, 'Unverified Assumption');
  }
  assert.match(out.approval.note, /not approval/);
  assert.ok(out.recommendations.some((r) => r.reason === 'noLeadData'));
});

test('recommendations: lead quality can change a cost-only verdict', () => {
  const leadQuality = analyzeLeadQuality(leadData(), { now: NOW });
  const out = buildRecommendations({
    targetCost: 100, leadQuality,
    adRows: [adRow('Poor set', 500, 5), adRow('Good set', 900, 2)], // Poor: keep by cost; Good: very expensive
  }, { now: NOW });
  const get = (name) => out.recommendations.find((r) => r.subject === name && r.basis.length);
  assert.equal(get('Poor set').type, 'fix');
  assert.equal(get('Poor set').reason, 'poorLeadQuality');
  assert.equal(get('Good set').type, 'fix');
  assert.equal(get('Good set').reason, 'goodLeadsHighCost');
});

test('recommendations: unverified options and untested ad sets come from the plan', async () => {
  const research = await runAudienceResearch(input(), provider(rawResearch()), { now: NOW });
  const plan = proposeAudienceTests(research, { targetCost: 100, now: NOW });
  const out = buildRecommendations({ plan, targetCost: 100 }, { now: NOW });
  const types = out.recommendations.map((r) => `${r.type}:${r.subject}`);
  assert.ok(types.includes('verify-option:Gift buyers'));
  assert.ok(types.includes('test-next:Daily commuters'));
  assert.ok(out.recommendations.every((r) => r.requiresOwnerApproval));
});

test('recommendations: bad input is refused; no target asks for one, never guesses', () => {
  for (const bad of [null, { adRows: [{ nope: 1 }] }, { targetCost: -1 }, { plan: { type: 'x' } }, { leadQuality: {} }, { extra: 1 }]) {
    assert.throws(() => buildRecommendations(bad, { now: NOW }), IntelError, JSON.stringify(bad));
  }
  const out = buildRecommendations({ adRows: [adRow('A', 500, 5)] }, { now: NOW });
  assert.equal(out.recommendations.find((r) => r.subject === 'A').type, 'none');
  assert.ok(out.recommendations.some((r) => r.reason === 'noTarget'));
  assert.ok(buildRecommendations({}, { now: NOW }).recommendations.some((r) => r.reason === 'noAdData'));
});
