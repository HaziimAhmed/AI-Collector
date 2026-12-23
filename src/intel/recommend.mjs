// Campaign Recommendations. Combines (any of) research, the audience plan, Ads
// Manager rows and lead quality into advice. Advice is not approval: every item
// needs the owner's approval for that exact action, and nothing is done here.
// Cost rules are the starting rules of thumb in src/modules/ads/rules.js.

import { Check, IntelError, assertOk } from './contract.mjs';
import { fillKinds, adMetrics } from '../modules/ads/metrics.js';
import { suggest, warnings as adWarnings } from '../modules/ads/rules.js';

export const TYPE = 'ai-collector-campaign-recommendations';
export const VERSION = 1;
const ORDER = ['stop', 'fix', 'verify-option', 'wait', 'keep', 'test-next', 'collect-data', 'none'];

function validateInput(input) {
  const check = new Check();
  if (!check.object(input, 'input', ['plan', 'adRows', 'leadQuality', 'targetCost'])) return check;
  if (input.targetCost !== undefined) check.number(input.targetCost, 'input.targetCost', { min: 0.000001, max: 1e9 });
  if (input.adRows !== undefined && check.array(input.adRows, 'input.adRows', { max: 5000 })) {
    input.adRows.forEach((r, i) => {
      if (!isRow(r)) check.fail(`input.adRows[${i}]`, 'is not an Ads Manager row (campaign, adset, spend, results needed)');
    });
  }
  if (input.plan !== undefined && input.plan?.type !== 'ai-collector-meta-audience-plan') check.fail('input.plan', 'is not an audience plan');
  if (input.leadQuality !== undefined && input.leadQuality?.type !== 'ai-collector-lead-quality') check.fail('input.leadQuality', 'is not a lead quality result');
  return check;
}
const isRow = (r) => r && typeof r === 'object' && typeof r.campaign === 'string'
  && (r.spend === null || Number.isFinite(r.spend)) && (r.results === null || Number.isFinite(r.results));

function aggregate(rows) {
  const groups = new Map();
  for (const row of fillKinds(rows)) {
    const key = JSON.stringify([row.adset || row.campaign, row.kind]);
    const g = groups.get(key) ?? { adset: row.adset || row.campaign, kind: row.kind, spend: null, results: null, impressions: null, clicks: null, reach: null };
    for (const f of ['spend', 'results', 'impressions', 'clicks', 'reach']) if (row[f] !== null && row[f] !== undefined) g[f] = (g[f] ?? 0) + row[f];
    groups.set(key, g);
  }
  return [...groups.values()].map(adMetrics);
}

let n = 0;
const rec = (fields) => ({
  id: `rec-${++n}`, label: 'Unverified Assumption', isAdvice: true,
  requiresOwnerApproval: true, ownerApproval: null, ...fields,
});

export function buildRecommendations(input, { now = new Date() } = {}) {
  assertOk(validateInput(input), 'The recommendation input');
  n = 0;
  const list = [];
  const quality = new Map((input.leadQuality?.adSets ?? []).map((s) => [s.adSet, s]));

  for (const set of aggregate(input.adRows ?? [])) {
    const base = suggest(set, input.targetCost ?? null);
    let { action, reason } = base;
    const lq = quality.get(set.adset);
    const basis = [{ fact: 'spend', value: set.spend }, { fact: 'results', value: set.results }, { fact: 'costPerResult', value: set.cpr === null ? null : Math.round(set.cpr * 100) / 100 },
      { fact: 'source', value: 'owner Ads Manager export' }];
    let confidence = (set.results ?? 0) >= 5 ? 'medium' : 'low';
    if (lq) basis.push({ fact: 'leadQuality', value: lq.verdict, qualifiedRate: lq.qualifiedRate, decided: lq.decided });
    if (lq?.verdict === 'below-average' && (action === 'keep' || action === 'wait')) { action = 'fix'; reason = 'poorLeadQuality'; }
    else if (lq?.verdict === 'above-average' && action === 'stop' && reason === 'veryExpensive') { action = 'fix'; reason = 'goodLeadsHighCost'; }
    else if (action === 'keep' && (!lq || !lq.sufficient)) { confidence = 'low'; basis.push({ fact: 'note', value: 'lead quality not known yet' }); }
    list.push(rec({
      type: action, subject: set.adset, reason, confidence, basis,
      warnings: adWarnings(set),
      why: `Starting rule of thumb (not a Meta rule): ${reason}.`,
      wrongIf: 'The owner\'s target cost, the result definition or the reporting period is different from what was assumed.',
    }));
  }

  for (const adSet of input.plan?.adSets ?? []) {
    for (const blocker of adSet.blockers) {
      list.push(rec({ type: 'verify-option', subject: adSet.name, reason: 'unverifiedOption', confidence: 'high', basis: [{ fact: 'blocker', value: blocker }],
        why: 'A targeting option counts as real only when the owner sees it in Ads Manager.', wrongIf: 'It is already verified and the plan is out of date.' }));
    }
    if (adSet.readyToBuild && !(input.adRows ?? []).some((r) => r.adset === adSet.name)) {
      list.push(rec({ type: 'test-next', subject: adSet.name, reason: 'readyToTest', confidence: 'low', basis: [{ fact: 'proposal', value: adSet.id }],
        why: adSet.hypothesis, wrongIf: adSet.stopRule }));
    }
  }
  if (!input.leadQuality) {
    list.push(rec({ type: 'collect-data', subject: 'lead quality', reason: 'noLeadData', confidence: 'high', basis: [],
      why: 'Cost per result alone cannot show whether the leads are any good.', wrongIf: 'The campaign does not aim at leads.' }));
  }
  if (!input.adRows?.length && !input.plan) {
    list.push(rec({ type: 'collect-data', subject: 'campaign results', reason: 'noAdData', confidence: 'high', basis: [],
      why: 'There are no Ads Manager rows and no plan to recommend from.', wrongIf: 'Not applicable.' }));
  }
  if (input.adRows?.length && !(input.targetCost > 0)) {
    list.push(rec({ type: 'collect-data', subject: 'target cost per result', reason: 'noTarget', confidence: 'high', basis: [],
      why: 'Keep / Fix / Stop needs the owner\'s target cost per result.', wrongIf: 'Not applicable.' }));
  }

  list.sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
  return {
    type: TYPE, version: VERSION, generatedAt: now.toISOString(), recommendations: list,
    approval: { required: true, note: 'Advice is not approval. Nothing was published, changed, paused or spent. A suggestion such as Stop or Keep needs the owner\'s explicit approval for that exact action (CLAUDE.md, section 8).' },
  };
}

export { IntelError };
