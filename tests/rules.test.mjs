// Checks the Keep / Fix / Stop / Wait rules.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readReport } from '../src/modules/ads/report.js';
import { adMetrics, fillKinds } from '../src/modules/ads/metrics.js';
import { suggest, warnings } from '../src/modules/ads/rules.js';
import { TEXT } from '../src/shared/i18n.js';

const action = (spend, results, target = 100) =>
  suggest({ kind: 'lead', spend, results }, target).action;

test('stop: no results after twice the target', () => {
  assert.equal(action(200, null), 'stop');
  assert.equal(action(199, null), 'wait');
});

test('stop: very expensive after three times the target', () => {
  assert.equal(action(300, 1), 'stop'); // 300 per result
  assert.equal(action(300, 2), 'fix'); // 150 per result
  assert.equal(action(400, 2), 'fix'); // exactly double is not "above double"
  assert.equal(action(299, 1), 'fix');
});

test('keep: at least 5 results at or below the target', () => {
  assert.equal(action(500, 5), 'keep');
  assert.equal(action(400, 4), 'wait');
});

test('wait: not enough spend or results', () => {
  assert.equal(suggest({ kind: 'lead', spend: 150, results: 1 }, 100).reason, 'lowSpend');
  assert.equal(suggest({ kind: 'lead', spend: 90, results: 1 }, 100).reason, 'fewResults');
});

test('no suggestion without a target or data', () => {
  for (const target of [0, -5, NaN, undefined]) assert.equal(action(500, 5, target ?? null), 'none');
  assert.equal(suggest({ kind: '', spend: 500, results: 5 }, 100).action, 'none');
  assert.equal(action(null, 5), 'none');
});

test('warnings for a low click rate and high frequency', () => {
  assert.deepEqual(warnings({ ctr: 0.99, frequency: 3.01 }), ['lowClickRate', 'highFrequency']);
  assert.deepEqual(warnings({ ctr: 1, frequency: 3 }), []);
  assert.deepEqual(warnings({ ctr: null, frequency: null }), []);
});

test('the sample report with targets WhatsApp 60, lead form 200, clicks 2', () => {
  const sample = readFileSync(new URL('../samples/ads-report-sample.csv', import.meta.url), 'utf8');
  const targets = { whatsapp: 60, lead: 200, other: 2 };
  const ads = fillKinds(readReport(sample).rows).map(adMetrics);
  assert.deepEqual(ads.map((ad) => suggest(ad, targets[ad.kind]).action),
    ['keep', 'stop', 'stop', 'keep', 'fix', 'keep']);
  assert.deepEqual(ads.map((ad) => warnings(ad).length), [0, 1, 1, 0, 2, 0]);
});

test('every suggestion, reason and warning has words in both languages', () => {
  const keys = ['stop', 'fix', 'wait', 'keep', 'none'].map((name) => `action_${name}`)
    .concat(['noTarget', 'noData', 'noResults', 'veryExpensive', 'onTarget', 'aboveTarget', 'fewResults', 'lowSpend'].map((name) => `reason_${name}`))
    .concat(['warn_lowClickRate', 'warn_highFrequency']);
  for (const key of keys) assert.ok(TEXT.en[key] && TEXT.ar[key], key);
});
