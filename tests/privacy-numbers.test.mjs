// Regression: computed decimals (costs) are not phone numbers, but real
// phone-number shapes are still masked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redact } from '../engine/guard.mjs';
import { redact as intelRedact } from '../src/intel/safe.mjs';
import { privacyReview } from '../src/orchestration/security.mjs';

const kept = [
  '55.19101123595506',
  '196.46666666666667',
  '0.30000000000000004',
  '123456789.123456789',
  'cost per result 55.19101123595506 EUR',
];

const masked = [
  '+20 100 123 4567',
  '01001234567',
  '010-0123-4567',
  '100.123.4567',
  '0100.1234567',
  '+55.19101123595506',
  '1234567890.5',
  '١٠٠١٢٣٤٥٦٧٨', // Arabic-Indic digits
];

test('plain decimals such as computed costs are left as they are', () => {
  for (const text of kept) {
    assert.equal(redact(text), text, text);
    assert.equal(intelRedact(text), text, text);
  }
});

test('phone-number shapes are still masked', () => {
  for (const text of masked) {
    assert.match(redact(text), /\[number\]/, text);
    assert.doesNotMatch(redact(text), /\d{4}/, text);
  }
});

test('a decimal next to a phone number does not shield the phone number', () => {
  const out = redact('cost 55.19101123595506, call 01001234567');
  assert.match(out, /55\.19101123595506/);
  assert.match(out, /call \[number\]/);
});

test('the privacy review no longer blocks an unrounded cost, but still blocks a phone number', () => {
  assert.equal(privacyReview({ plan: { costPerResult: 55.19101123595506 } }).verdict, 'pass');
  assert.equal(privacyReview({ plan: { note: 'call 01001234567' } }).verdict, 'block');
  assert.equal(privacyReview({ plan: { note: 'write to someone@example.org' } }).verdict, 'block');
});

test('a bracketed area code with spaces is masked (owner-approved guard fix)', () => {
  for (const phone of ['(010) 0123 4567', '+20 (100) 123 4567', '(02) 2345 6789']) {
    assert.match(redact(phone), /\[number\]/, phone);
    assert.equal(privacyReview({ plan: { note: phone } }).verdict, 'block', phone);
  }
});

test('the wider separator rule adds no false alarms on dates, amounts and ids', () => {
  for (const ok of ['2026-12-12', 'Budget 1 500 000 EGP', '2026-11-01 to 2026-11-30', 'CPR 72.22, spend 1840', 'L-0001', 'Campaign 2026 Q4 - 12 ads (3 sets)']) {
    assert.doesNotMatch(redact(ok), /\[number\]/, ok);
  }
});
