// Meta Audience Intelligence: turns a valid research document into ad-set /
// audience TEST PROPOSALS. It only proposes. It never calls Meta, never creates
// or changes anything, and every proposal waits for the owner's approval of that
// exact action (CLAUDE.md, section 8).

import { Check, IntelError, assertOk } from './contract.mjs';
import { validateResearchOutput } from './research.mjs';
import { LIMITS } from '../modules/ads/rules.js';

export const TYPE = 'ai-collector-meta-audience-plan';
export const VERSION = 1;
const NEVER_CHANGE = ['create', 'publish', 'activate', 'change', 'pause', 'spend'];

const jaccard = (a, b) => {
  const [x, y] = [new Set(a), new Set(b)];
  const both = [...x].filter((v) => y.has(v)).length;
  const all = new Set([...x, ...y]).size;
  return all ? both / all : 0;
};

// options: { targetCost?: number (owner's cost per result), maxAdSets?: 1..6 }
export function proposeAudienceTests(research, { targetCost, maxAdSets = 4, now = new Date() } = {}) {
  assertOk(validateResearchOutput(research, { now }), 'The research document');
  if (!Number.isInteger(maxAdSets) || maxAdSets < 1 || maxAdSets > 6) throw new IntelError('maxAdSets must be a whole number from 1 to 6.');
  if (targetCost !== undefined && !(typeof targetCost === 'number' && targetCost > 0 && Number.isFinite(targetCost))) {
    throw new IntelError('targetCost must be a positive number (the owner\'s cost per result).');
  }

  const general = research.metaTargetingOptions.filter((o) => !o.segmentIds?.length);
  const exclusions = research.exclusions.map((e) => ({ id: e.id, statement: e.statement, label: e.label }));
  const chosen = research.segments.slice(0, maxAdSets);

  const adSets = chosen.map((segment, index) => {
    const own = research.metaTargetingOptions.filter((o) => o.segmentIds?.includes(segment.id));
    const options = [...general, ...own].map((o) => ({
      optionId: o.id, name: o.optionName, type: o.optionType, label: o.label, status: o.status,
    }));
    const blockers = options.filter((o) => o.status !== 'verified')
      .map((o) => `Check "${o.name}" (${o.type}) in Ads Manager for the target country before using it.`);
    if (!own.length) blockers.push(`No targeting option is linked to "${segment.name}" yet.`);
    return {
      id: `adset-${index + 1}`,
      segmentId: segment.id,
      name: segment.name,
      hypothesis: `${segment.name} respond to the offer better than the other tested segments. (${segment.label})`,
      options,
      exclusionIds: exclusions.map((e) => e.id),
      changesOneThing: 'audience segment only; use the same ad and offer in every ad set',
      readyToBuild: blockers.length === 0,
      blockers,
      stopRule: targetCost
        ? `Stop this test ad set if it has no result after spending ${LIMITS.fixSpend * targetCost}, or costs more than ${LIMITS.stopCost} times the target (${LIMITS.stopCost * targetCost}) per result after spending ${LIMITS.stopSpend * targetCost}. These are starting rules of thumb, not Meta rules.`
        : 'Not set: the owner has not given a target cost per result.',
      minimumSpendBeforeJudging: targetCost ? LIMITS.fixSpend * targetCost : null,
      status: 'proposal',
      requiresOwnerApproval: true,
      ownerApproval: null,
    };
  });

  const warnings = [];
  for (let i = 0; i < adSets.length; i += 1) {
    for (let j = i + 1; j < adSets.length; j += 1) {
      const share = jaccard(adSets[i].options.map((o) => o.name), adSets[j].options.map((o) => o.name));
      if (share > 0.5) warnings.push(`${adSets[i].name} and ${adSets[j].name} share ${Math.round(share * 100)}% of their options; they may compete in the same auction and the test would be unclear.`);
    }
  }
  if (research.segments.length > chosen.length) warnings.push(`${research.segments.length - chosen.length} segment(s) were not proposed (limit ${maxAdSets} ad sets).`);
  if (!targetCost) warnings.push('No target cost per result was given, so no spend thresholds were proposed.');

  const plan = {
    type: TYPE, version: VERSION, generatedAt: now.toISOString(),
    appliesTo: { geography: research.input.geography, product: research.input.product },
    adSets, exclusions, warnings,
    approval: { required: true, note: 'Nothing here was created in Meta. The owner must approve each exact action (CLAUDE.md, section 8).', neverDoneByThisSystem: NEVER_CHANGE },
  };
  assertOk(validateAudiencePlan(plan), 'The audience plan');
  return plan;
}

export function validateAudiencePlan(plan) {
  const check = new Check();
  if (!check.object(plan, 'plan', ['type', 'version', 'generatedAt', 'appliesTo', 'adSets', 'exclusions', 'warnings', 'approval'])) return check;
  if (plan.type !== TYPE) check.fail('plan.type', `must be "${TYPE}"`);
  if (check.array(plan.adSets, 'plan.adSets', { min: 1, max: 6 })) {
    plan.adSets.forEach((a, i) => {
      if (a.status !== 'proposal') check.fail(`plan.adSets[${i}].status`, 'must be "proposal"');
      if (a.requiresOwnerApproval !== true) check.fail(`plan.adSets[${i}].requiresOwnerApproval`, 'must be true');
      if (a.ownerApproval !== null) check.fail(`plan.adSets[${i}].ownerApproval`, 'a proposal carries no approval');
      if (a.readyToBuild && a.options.some((o) => o.status !== 'verified')) check.fail(`plan.adSets[${i}].readyToBuild`, 'unverified options cannot be ready');
    });
  }
  if (plan.approval?.required !== true) check.fail('plan.approval.required', 'must be true');
  return check;
}
