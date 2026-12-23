// Checks the project brief (step F2): it starts empty and stays private.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIELDS, cleanBrief, missingFields, isEmpty, toFile, fromFile } from '../src/modules/audience/answers.js';

test('an empty brief is empty, and the name stays out of search', () => {
  assert.ok(isEmpty(cleanBrief({})));
  assert.equal(cleanBrief({}).nameInSearch, false);
});

// If this fails, a project could be remembered and reach the next one.
test('the brief code never stores anything in the browser', async () => {
  const { readFileSync } = await import('node:fs');
  const code = readFileSync(new URL('../src/modules/audience/answers.js', import.meta.url), 'utf8');
  assert.doesNotMatch(code, /localStorage|sessionStorage|indexedDB|document\.cookie|caches\./);
});

test('missing required answers are listed, and "Unknown" counts as an answer', () => {
  assert.deepEqual(missingFields(cleanBrief({ offer: '  ' })),
    ['offer', 'price', 'buyerPlaces', 'goal', 'response', 'languages']);
  const all = Object.fromEntries(FIELDS.map(({ id }) => [id, 'Unknown']));
  assert.deepEqual(missingFields(cleanBrief(all)), []);
});

test('a saved brief opens again, and only known fields are read', () => {
  const brief = cleanBrief({ offer: ' Test item \n\n second line ', price: '10 units', nameInSearch: 'on' });
  assert.equal(brief.offer, 'Test item\nsecond line');
  assert.deepEqual(fromFile(toFile(brief)), brief);

  const opened = fromFile(JSON.stringify({
    type: 'ai-collector-brief', version: 1,
    brief: { offer: 'x', history: 'old', price: 5, nameInSearch: 'yes' },
  }));
  assert.equal(opened.history, undefined);
  assert.equal(opened.price, '');
  assert.equal(opened.nameInSearch, false);
});

test('other files are refused', () => {
  for (const text of ['', 'not json', 'null', '{}', '{"type":"ai-collector-brief","version":2,"brief":{}}']) {
    assert.equal(fromFile(text), null, text);
  }
});
