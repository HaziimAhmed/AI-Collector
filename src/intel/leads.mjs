// Lead Quality Analysis. It works on anonymous lead records: an opaque id, the ad
// set, a date, three short answers and an outcome. There is no field for a name,
// phone number or e-mail, and values that look like one are refused.
// A rate is shown with its uncertainty. Too few leads means "not enough data".

import { redact } from './safe.mjs';
import { Check, IntelError, assertOk, isIsoTime } from './contract.mjs';

export const TYPE = 'ai-collector-lead-quality';
export const VERSION = 1;
export const OUTCOMES = ['qualified', 'won', 'unqualified', 'lost', 'no-answer', 'pending'];
const GOOD = ['qualified', 'won'];
const DECIDED = ['qualified', 'won', 'unqualified', 'lost'];
const BUDGET = ['yes', 'partly', 'no', 'unknown'];
const TIMELINE = ['now', 'soon', 'later', 'unknown'];
const ID = /^[A-Za-z0-9_-]{1,40}$/;
export const MIN_SAMPLE = 30;

export function validateLeadInput(input, { now = new Date() } = {}) {
  const check = new Check();
  if (!check.object(input, 'input', ['leads', 'spend', 'minSample'])) return check;
  if (input.minSample !== undefined) check.number(input.minSample, 'input.minSample', { min: 5, max: 1000, integer: true });
  const spend = new Set();
  if (input.spend !== undefined && check.array(input.spend, 'input.spend', { max: 200 })) {
    input.spend.forEach((s, i) => {
      if (!check.object(s, `input.spend[${i}]`, ['adSet', 'amount'])) return;
      check.string(s.adSet, `input.spend[${i}].adSet`, { max: 120 });
      check.number(s.amount, `input.spend[${i}].amount`, { min: 0, max: 1e9 });
      if (spend.has(s.adSet)) check.fail(`input.spend[${i}].adSet`, 'is listed twice');
      spend.add(s.adSet);
    });
  }
  if (check.array(input.leads, 'input.leads', { max: 20000 })) {
    const ids = new Set();
    input.leads.forEach((lead, i) => {
      const path = `input.leads[${i}]`;
      if (!check.object(lead, path, ['id', 'adSet', 'receivedAt', 'answers', 'outcome'])) return;
      if (typeof lead.id !== 'string' || !ID.test(lead.id) || redact(lead.id) !== lead.id) check.fail(`${path}.id`, 'must be an opaque code of letters, digits, - or _ (no names, phones or e-mails)');
      else if (ids.has(lead.id)) check.fail(`${path}.id`, 'is used twice');
      ids.add(lead.id);
      if (check.string(lead.adSet, `${path}.adSet`, { max: 120 }) && redact(lead.adSet) !== lead.adSet) check.fail(`${path}.adSet`, 'looks like personal data');
      if (check.time(lead.receivedAt, `${path}.receivedAt`) && Date.parse(lead.receivedAt) > now.getTime() + 60000) check.fail(`${path}.receivedAt`, 'is in the future');
      check.oneOf(lead.outcome, `${path}.outcome`, OUTCOMES);
      if (check.object(lead.answers, `${path}.answers`, ['budgetFit', 'timeline'])) {
        check.oneOf(lead.answers.budgetFit, `${path}.answers.budgetFit`, BUDGET);
        check.oneOf(lead.answers.timeline, `${path}.answers.timeline`, TIMELINE);
      }
    });
  }
  return check;
}

// 95% Wilson interval for a share.
export function wilson(successes, total) {
  if (!total) return null;
  const z = 1.96;
  const p = successes / total;
  const denom = 1 + (z * z) / total;
  const centre = (p + (z * z) / (2 * total)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / denom;
  return [Math.max(0, centre - margin), Math.min(1, centre + margin)];
}

const round = (n, d = 3) => (n === null ? null : Number(n.toFixed(d)));
const count = (list, key, options) => Object.fromEntries(options.map((o) => [o, list.filter((l) => l.answers[key] === o).length]));

function summarise(name, leads, spend, minSample) {
  const decided = leads.filter((l) => DECIDED.includes(l.outcome));
  const qualified = leads.filter((l) => GOOD.includes(l.outcome)).length;
  const interval = wilson(qualified, decided.length);
  const amount = spend.get(name);
  return {
    adSet: name,
    total: leads.length,
    decided: decided.length,
    qualified,
    pending: leads.filter((l) => l.outcome === 'pending').length,
    noAnswer: leads.filter((l) => l.outcome === 'no-answer').length,
    qualifiedRate: decided.length ? round(qualified / decided.length) : null,
    interval: interval ? interval.map((n) => round(n)) : null,
    sufficient: decided.length >= minSample,
    spend: amount ?? null,
    costPerQualified: amount !== undefined && qualified ? round(amount / qualified, 2) : null,
    budgetFit: count(leads, 'budgetFit', BUDGET),
    timeline: count(leads, 'timeline', TIMELINE),
  };
}

export function analyzeLeadQuality(input, { now = new Date() } = {}) {
  assertOk(validateLeadInput(input, { now }), 'The lead data');
  const minSample = input.minSample ?? MIN_SAMPLE;
  const spend = new Map((input.spend ?? []).map((s) => [s.adSet, s.amount]));
  const groups = new Map();
  for (const lead of input.leads) {
    if (!groups.has(lead.adSet)) groups.set(lead.adSet, []);
    groups.get(lead.adSet).push(lead);
  }
  const overall = summarise('(all)', input.leads, new Map(), minSample);
  const adSets = [...groups].map(([name, leads]) => summarise(name, leads, spend, minSample)).sort((a, b) => a.adSet.localeCompare(b.adSet));

  // Above or below average only when the whole interval is on one side and there is enough data.
  for (const set of adSets) {
    set.verdict = 'not-enough-data';
    if (set.sufficient && overall.sufficient && set.interval && overall.qualifiedRate !== null) {
      if (set.interval[0] > overall.qualifiedRate) set.verdict = 'above-average';
      else if (set.interval[1] < overall.qualifiedRate) set.verdict = 'below-average';
      else set.verdict = 'unclear';
    }
  }
  const warnings = [];
  if (!input.leads.length) warnings.push('No leads were supplied.');
  const thin = adSets.filter((s) => !s.sufficient).map((s) => s.adSet);
  if (thin.length) warnings.push(`Fewer than ${minSample} decided leads, so no judgement: ${thin.join(', ')}.`);
  const unknownSpend = [...spend.keys()].filter((name) => !groups.has(name));
  if (unknownSpend.length) warnings.push(`Spend given for ad sets with no leads: ${unknownSpend.join(', ')}.`);
  warnings.push('Qualified means what the owner decided it means; the system does not define it. Answers are self-reported by the lead.');

  return { type: TYPE, version: VERSION, generatedAt: now.toISOString(), minSample, overall, adSets, warnings };
}

export { IntelError, isIsoTime };
