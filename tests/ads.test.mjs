// Checks that ad reports are read correctly. The sample report is made up.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCsv, readReport } from '../src/modules/ads/report.js';

const sample = readFileSync(new URL('../samples/ads-report-sample.csv', import.meta.url), 'utf8');

test('the sample report is read with its currency', () => {
  const { rows, currency, skipped } = readReport(sample);
  assert.equal(rows.length, 6);
  assert.equal(currency, 'EGP');
  assert.equal(skipped, 0);
  assert.equal(rows[0].spend, 2100);
  assert.equal(rows[1].ad, 'صورة - قهوة الصبح');
  assert.equal(rows[2].ad, 'Carousel - gift box, 3 sizes');
});

test('WhatsApp conversations and lead forms are kept separate', () => {
  const { rows } = readReport(sample);
  assert.deepEqual(rows.map((row) => row.kind), ['whatsapp', 'whatsapp', 'whatsapp', 'lead', 'lead', 'other']);
  assert.equal(rows[0].whatsapp, 42);
  assert.equal(rows[0].leads, null);
  assert.equal(rows[3].leads, 27);
  assert.equal(rows[3].whatsapp, 3);
});

test('an empty cell is unknown, not zero', () => {
  const { rows } = readReport(sample);
  assert.equal(rows[2].results, null);
});

test('quotes, line endings and thousands separators are understood', () => {
  assert.deepEqual(parseCsv('﻿a,"b ""x"", y"\r\n1,2\r\n'), [['a', 'b "x", y'], ['1', '2']]);
  const text = 'Campaign name,Results,Amount spent (EGP),Impressions\nA,3,"1,234.50","10,000"\n,3,"1,234.50","10,000"\n';
  const { rows, skipped } = readReport(text);
  assert.equal(rows[0].spend, 1234.5);
  assert.equal(rows[0].impressions, 10000);
  assert.equal(skipped, 1, 'the summary line without a campaign is skipped');
});

test('a wrong or empty file is refused with a reason', () => {
  assert.equal(readReport('').error, 'empty');
  const result = readReport('full_name,phone\nSomeone,0100\n');
  assert.equal(result.error, 'missing');
  assert.deepEqual(result.missing, ['campaign', 'results', 'spend', 'impressions']);
  assert.equal(result.rows, undefined, 'nothing from a wrong file is shown');
});
