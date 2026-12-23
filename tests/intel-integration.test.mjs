import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runPipeline } from '../src/intel/pipeline.mjs';
import { buildReport } from '../src/intel/report.mjs';
import { analyzeLeadQuality } from '../src/intel/leads.mjs';
import { analyzeCompetitors } from '../src/intel/competitors.mjs';
import { readReport } from '../src/modules/ads/report.js';
import { IntelError } from '../src/intel/contract.mjs';
import { readFileSync } from 'node:fs';
import { NOW, input, rawResearch, provider, competitorInput, makeLeads } from './fixtures/intel-synthetic.mjs';

const full = () => ({
  input: input(), provider: provider(), competitors: competitorInput(), targetCost: 100,
  leads: { leads: [...makeLeads('Daily commuters', 40, 30), ...makeLeads('Gift buyers', 40, 8)], spend: [{ adSet: 'Daily commuters', amount: 600 }] },
  adRows: [{ campaign: 'SYNTHETIC', adset: 'Daily commuters', ad: 'a', delivery: 'active', type: 'lead', kind: 'lead', results: 6, spend: 500, impressions: 9000, reach: 4000, clicks: 150, whatsapp: null, leads: 6, start: '', end: '' }],
});

test('the whole pipeline runs on synthetic data and every part reaches the report', async () => {
  const out = await runPipeline(full(), { now: NOW });
  assert.deepEqual(out.errors, []);
  assert.equal(out.ok, true);
  assert.deepEqual(Object.keys(out.results).sort(), ['competitors', 'leadQuality', 'plan', 'recommendations', 'report', 'research']);
  const md = out.results.report.markdown;
  for (const heading of ['Summary', 'Market overview', 'Segments', 'Meta targeting options', 'Competitors', 'Audience test proposals', 'Lead quality', 'Recommendations', 'Sources']) {
    assert.match(md, new RegExp(heading));
  }
  assert.match(md, /Platform-Verified Option; verified/);
  assert.match(md, /TO VERIFY in Ads Manager/);
  assert.match(md, /retrieved 2026-12-11T10:00:00Z/);
  assert.match(md, /Advice is not approval/);
  assert.deepEqual(out.results.report.missingSections, []);
});

test('lead quality and ad rows meet in the recommendations', async () => {
  const out = await runPipeline(full(), { now: NOW });
  const mine = out.results.recommendations.recommendations.filter((r) => r.subject === 'Daily commuters');
  assert.ok(mine.some((r) => r.basis.some((b) => b.fact === 'leadQuality')));
});

test('a failing research provider stops only what depends on it', async () => {
  const parts = { ...full(), provider: async () => { throw new Error('network down, key sk-ant-abc123456789 jo@x.test'); } };
  const out = await runPipeline(parts, { now: NOW });
  assert.equal(out.ok, false);
  assert.deepEqual(out.errors.map((e) => e.stage), ['research', 'plan']);
  assert.doesNotMatch(JSON.stringify(out.errors), /jo@x\.test/);
  assert.ok(out.results.competitors && out.results.leadQuality && out.results.recommendations && out.results.report);
  assert.match(out.results.report.markdown, /Not available: no research/);
  assert.ok(out.results.report.missingSections.includes('2. Market overview'));
});

test('bad data in one stage is reported and the others still run', async () => {
  const parts = full();
  parts.leads = { leads: [{ id: 'a@b.test' }] };
  parts.competitors = { nope: 1 };
  const out = await runPipeline(parts, { now: NOW });
  assert.deepEqual(out.errors.map((e) => e.stage).sort(), ['competitors', 'leadQuality']);
  assert.ok(out.results.research && out.results.plan && out.results.report);
});

test('each module works alone, without the others', () => {
  assert.equal(analyzeLeadQuality({ leads: makeLeads('x', 3, 1) }, { now: NOW }).adSets[0].verdict, 'not-enough-data');
  assert.equal(analyzeCompetitors(competitorInput(), { now: NOW }).coverage, 'partial');
  const empty = buildReport({}, { now: NOW });
  assert.equal(empty.missingSections.length, 10);
  assert.match(empty.markdown, /No research was supplied/);
});

test('the report refuses parts of the wrong type or invalid research', async () => {
  assert.throws(() => buildReport({ research: { type: 'other' } }, { now: NOW }), IntelError);
  assert.throws(() => buildReport({ stray: 1 }, { now: NOW }), IntelError);
  assert.throws(() => buildReport({}, { title: '', now: NOW }), /title/);
  const out = await runPipeline(full(), { now: NOW });
  const broken = structuredClone(out.results.research);
  broken.segments = [];
  assert.throws(() => buildReport({ research: broken }, { now: NOW }), /not valid/);
});

test('the report never carries a link that is not a listed source, or personal data', async () => {
  const parts = full();
  parts.competitors.competitors[0].name = 'Rival One';
  parts.competitors.competitors[0].observations[0].statement = 'Price. See https://evil.test/x mail a@b.test';
  const out = await runPipeline(parts, { now: NOW });
  assert.doesNotMatch(out.results.report.markdown, /evil\.test|a@b\.test/);
  assert.match(out.results.report.markdown, /example\.test\/commuter-survey/);
});

test('the sample Ads Manager export feeds the pipeline', async () => {
  const csv = readFileSync(new URL('../samples/ads-report-sample.csv', import.meta.url), 'utf8');
  const parts = { input: input(), provider: provider(), adRows: readReport(csv).rows, targetCost: 60 };
  const out = await runPipeline(parts, { now: NOW });
  assert.equal(out.ok, true);
  assert.ok(out.results.recommendations.recommendations.some((r) => ['keep', 'stop', 'fix', 'wait'].includes(r.type)));
});

test('the pipeline never changes its inputs', async () => {
  const parts = full();
  const before = JSON.stringify([parts.input, parts.competitors, parts.leads, parts.adRows]);
  await runPipeline(parts, { now: NOW });
  assert.equal(JSON.stringify([parts.input, parts.competitors, parts.leads, parts.adRows]), before);
});
