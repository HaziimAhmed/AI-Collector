// Checks the calculations against numbers worked out from the made-up sample.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readReport } from '../src/modules/ads/report.js';
import { adMetrics, totals, byCampaign, byKind } from '../src/modules/ads/metrics.js';

const sample = readFileSync(new URL('../samples/ads-report-sample.csv', import.meta.url), 'utf8');
const { rows } = readReport(sample);
const round = (value) => (value === null ? null : Math.round(value * 100) / 100);

test('numbers for one ad', () => {
  const ad = adMetrics(rows[0]); // 2100 EGP, 42 results, 61500 views, 28400 people, 1180 clicks
  assert.equal(round(ad.cpr), 50);
  assert.equal(round(ad.ctr), 1.92);
  assert.equal(round(ad.cpm), 34.15);
  assert.equal(round(ad.frequency), 2.17);
});

test('no results gives no cost per result, not zero', () => {
  assert.equal(adMetrics(rows[2]).cpr, null);
  assert.equal(adMetrics({ ...rows[0], reach: null, impressions: 0 }).frequency, null);
  assert.equal(adMetrics({ ...rows[0], reach: null, impressions: 0 }).ctr, null);
});

test('totals for the whole report', () => {
  const total = totals(rows);
  assert.equal(round(total.spend), 9831.5);
  assert.equal(total.impressions, 219800);
  assert.equal(total.clicks, 2695);
  assert.equal(round(total.ctr), 1.23);
  assert.equal(round(total.cpm), 44.73);
  assert.equal(total.whatsapp, 54);
  assert.equal(total.leads, 33);
  assert.equal(total.reach, undefined, 'reach is never added up');
});

test('each campaign has its own cost per result', () => {
  const lines = byCampaign(rows).map((line) => [line.kind, round(line.spend), line.results, round(line.cpr)]);
  assert.deepEqual(lines, [
    ['whatsapp', 4090.5, 51, 80.21], // includes the ad that spent money with no result
    ['lead', 5220.75, 33, 158.2],
    ['other', 520.25, 310, 1.68],
  ]);
});

test('different result types are never added together', () => {
  assert.deepEqual(byKind(rows).map((line) => [line.kind, line.results]), [
    ['whatsapp', 51],
    ['lead', 33],
    ['other', 310],
  ]);
});

test('an ad with no result type joins its campaign only when that is clear', () => {
  const row = (kind) => ({ campaign: 'A', kind, spend: 10, results: kind ? 1 : null,
    impressions: 100, clicks: null, whatsapp: null, leads: null });
  assert.equal(byCampaign([row('lead'), row('')]).length, 1);
  assert.deepEqual(byCampaign([row('lead'), row('whatsapp'), row('')]).map((line) => line.kind), ['lead', 'whatsapp', '']);
});
