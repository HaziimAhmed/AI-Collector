// The campaign workflow. The stages are separate and strict:
//   create -> configure -> review -> edit (then review again) -> launch
// Launch is MOCK only: it writes a record and an audit entry. This folder never calls an ad
// service, a connector or the network. The owner types every number for every campaign
// (daily budget, days, total limit); nothing here has a built-in value for them.

import { createHash } from 'node:crypto';
import { canonical } from '../store/store.mjs';
import { guarded, notFound, invalid, refused } from './errors.mjs';
import { plainText, plainJson, slug, id } from './validate.mjs';
import { assertCanPublish } from './permissions.mjs';

export const STAGES = Object.freeze(['create', 'configure', 'review', 'edit', 'launch', 'launched-mock', 'cancelled']);
export const LAUNCH_ACTION = 'campaign.launch';
export const APPROVAL_MAX_AGE_MS = 10 * 60 * 1000; // an approval must be used within 10 minutes

// Every allowed step. Anything not listed here is refused.
export const MOVES = Object.freeze({
  create: ['configure', 'cancelled'],
  configure: ['configure', 'review', 'cancelled'],
  review: ['edit', 'launched-mock', 'cancelled'],
  edit: ['edit', 'review', 'cancelled'],
});

const SAFETY = Object.freeze({ maxAmount: 1e9, maxLimit: 1e12, maxDays: 3650, maxChannels: 10, maxRefs: 50 });
const CONFIG_KEYS = ['budget', 'durationDays', 'totalSpendLimit', 'channels', 'audience', 'creativeRefs'];

const sha = (text) => createHash('sha256').update(text).digest('hex');
const round2 = (n) => Math.round(n * 100) / 100;

function assertMove(campaign, to) {
  if (!(MOVES[campaign.stage] ?? []).includes(to)) {
    throw refused('illegal_stage_move', `A campaign cannot go from "${campaign.stage}" to "${to}".`);
  }
}

// The exact text the owner approves: this campaign + brief + settings + version, in a fixed
// order. The campaign id is included so one approval can never launch a different campaign.
export const reviewText = (campaign) => canonical({ campaignId: campaign.id, brief: campaign.brief, config: campaign.config, version: campaign.version });
export const reviewHashOf = (campaign) => sha(reviewText(campaign));
const launchLimits = (campaign) => ({
  currency: campaign.config.budget?.currency, plannedSpend: campaign.config.plannedSpend, totalSpendLimit: campaign.config.totalSpendLimit,
});

const isPositive = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

// Checks every value the owner typed. Returns the settings with plannedSpend added.
export function validateConfig(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw invalid('The campaign settings must be an object.');
  for (const key of Object.keys(input)) if (!CONFIG_KEYS.includes(key)) throw invalid(`"${key}" is not a campaign setting.`);
  for (const key of CONFIG_KEYS) if (input[key] === undefined) throw invalid(`The setting "${key}" is missing. The owner types every value.`);

  const { budget, durationDays, totalSpendLimit, channels, audience, creativeRefs } = input;
  if (budget === null || typeof budget !== 'object' || Array.isArray(budget)) throw invalid('The budget must hold an amount and a currency.');
  if (!isPositive(budget.amount) || budget.amount > SAFETY.maxAmount) throw invalid('The daily budget amount must be a number above zero.');
  if (typeof budget.currency !== 'string' || !/^[A-Za-z]{3}$/.test(budget.currency)) throw invalid('The currency must be a 3-letter code such as EGP.');
  if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > SAFETY.maxDays) throw invalid(`The duration must be a whole number of days from 1 to ${SAFETY.maxDays}.`);
  if (!isPositive(totalSpendLimit) || totalSpendLimit > SAFETY.maxLimit) throw invalid('The total spend limit must be a number above zero.');
  const planned = budget.amount * durationDays;
  if (planned > totalSpendLimit + 1e-9) throw invalid('The planned spend is above your total limit. Lower the budget or the days, or raise the limit.');

  if (!Array.isArray(channels) || channels.length < 1 || channels.length > SAFETY.maxChannels) throw invalid('Choose at least one channel.');
  const cleanChannels = channels.map((c) => slug(c, 'A channel'));
  if (new Set(cleanChannels).size !== cleanChannels.length) throw invalid('A channel is listed twice.');

  let cleanAudience;
  if (typeof audience === 'string') cleanAudience = plainText(audience, 'The audience', { max: 1000 });
  else if (audience && typeof audience === 'object' && !Array.isArray(audience) && Object.keys(audience).length) cleanAudience = plainJson(audience, 'The audience');
  else throw invalid('Describe the audience.');

  if (!Array.isArray(creativeRefs) || creativeRefs.length > SAFETY.maxRefs) throw invalid('The creative references must be a list.');
  const cleanRefs = creativeRefs.map((r) => plainText(r, 'A creative reference', { max: 200 }));

  return {
    budget: { amount: budget.amount, currency: budget.currency.toUpperCase() },
    durationDays, totalSpendLimit, channels: cleanChannels, audience: cleanAudience, creativeRefs: cleanRefs,
    plannedSpend: round2(planned),
  };
}

const withoutPlanned = ({ plannedSpend, ...rest }) => rest; // eslint-disable-line no-unused-vars

export function get(store, campaignId) {
  const campaign = store.getCampaign(id(campaignId, 'The campaign'));
  if (!campaign) throw notFound('The campaign');
  return campaign;
}

export function list(store, projectId) {
  if (!store.getProject(id(projectId, 'The project'))) throw notFound('The project');
  return store.listCampaigns({ projectId });
}

export function createCampaign(store, { projectId, name, brief = {} } = {}, actor = 'owner') {
  if (!store.getProject(id(projectId, 'The project'))) throw notFound('The project');
  const clean = { projectId, name: plainText(name, 'A campaign name', { max: 120 }), brief: plainJson(brief, 'The brief') };
  return guarded(() => store.insertCampaign(clean, actor));
}

export function configure(store, campaignId, input, actor = 'owner') {
  return guarded(() => store.transaction(() => {
    const campaign = get(store, campaignId);
    assertMove(campaign, 'configure');
    const config = validateConfig(input);
    store.updateCampaign(campaignId, { stage: 'configure', config, reviewHash: null }, actor, 'campaign.configure', { plannedSpend: config.plannedSpend, currency: config.budget.currency });
    return get(store, campaignId);
  }));
}

export function submitForReview(store, campaignId, actor = 'owner') {
  return guarded(() => store.transaction(() => {
    const campaign = get(store, campaignId);
    assertMove(campaign, 'review');
    const config = validateConfig(withoutPlanned(campaign.config)); // complete and still valid
    const ready = { ...campaign, config };
    store.updateCampaign(campaignId, { stage: 'review', config, reviewHash: reviewHashOf(ready) }, actor, 'campaign.review', { reviewHash: reviewHashOf(ready).slice(0, 8) });
    return get(store, campaignId);
  }));
}

// Changing a campaign after review: back to the edit stage, a new version, and the old
// review hash and every earlier approval stop counting.
export function edit(store, campaignId, { name, brief, config } = {}, actor = 'owner') {
  return guarded(() => store.transaction(() => {
    const campaign = get(store, campaignId);
    assertMove(campaign, 'edit');
    if (name === undefined && brief === undefined && config === undefined) throw invalid('Say what to change.');
    const patch = { stage: 'edit', version: campaign.version + 1, reviewHash: null };
    if (name !== undefined) patch.name = plainText(name, 'A campaign name', { max: 120 });
    if (brief !== undefined) patch.brief = plainJson(brief, 'The brief');
    if (config !== undefined) {
      if (config === null || typeof config !== 'object' || Array.isArray(config)) throw invalid('The campaign settings must be an object.');
      patch.config = validateConfig({ ...withoutPlanned(campaign.config), ...config });
    }
    store.updateCampaign(campaignId, patch, actor, 'campaign.edit', { approvalsInvalidated: true });
    return get(store, campaignId);
  }));
}

// What the owner is shown and approves. Use approveLaunch to record the decision.
export function reviewSummary(store, campaignId) {
  const campaign = get(store, campaignId);
  if (campaign.stage !== 'review') throw refused('wrong_stage', 'The campaign is not waiting for review.');
  return {
    campaignId, name: campaign.name, version: campaign.version, reviewHash: campaign.reviewHash,
    plannedSpend: campaign.config.plannedSpend, currency: campaign.config.budget.currency,
    totalSpendLimit: campaign.config.totalSpendLimit, durationDays: campaign.config.durationDays,
    dailyBudget: campaign.config.budget.amount, channels: campaign.config.channels,
  };
}

// The owner's decision on the exact version in review. Returns the approval id.
export function approveLaunch(store, campaignId, decision = 'approve', actor = 'owner') {
  const campaign = get(store, campaignId);
  if (campaign.stage !== 'review') throw refused('wrong_stage', 'Only a campaign in review can be approved.');
  if (!campaign.reviewHash || campaign.reviewHash !== reviewHashOf(campaign)) throw refused('review_hash_mismatch', 'The campaign changed after it was sent for review.');
  return guarded(() => store.recordApproval({ projectId: campaign.projectId, action: LAUNCH_ACTION, text: reviewText(campaign), limits: launchLimits(campaign), decision }, actor));
}

// Launch is mock only. One approval, one launch. Everything happens in one step: if any
// check fails nothing is changed and the approval is not used up.
export function launch(store, { campaignId, approvalId } = {}, actor = 'owner') {
  return guarded(() => store.transaction(() => {
    const campaign = get(store, campaignId);
    const project = store.getProject(campaign.projectId);
    if (project.archived) throw refused('project_archived', 'The project is archived. Restore it first.');
    if (campaign.stage !== 'review') throw refused('wrong_stage', `Only a campaign in review can be launched (this one is in "${campaign.stage}").`);
    if (!campaign.reviewHash || campaign.reviewHash !== reviewHashOf(campaign)) throw refused('review_hash_mismatch', 'The campaign no longer matches what was reviewed.');

    const approval = store.getApproval(id(approvalId, 'The approval'));
    if (!approval) throw refused('approval_not_found', 'There is no such approval.');
    if (approval.action !== LAUNCH_ACTION || approval.projectId !== campaign.projectId) throw refused('approval_wrong', 'This approval is not for launching this campaign.');
    if (approval.decision !== 'approve') throw refused('approval_refused', 'The owner refused this launch.');
    if (approval.usedAt) throw refused('approval_used', 'This approval was already used. Ask the owner again.');
    if (approval.textHash !== campaign.reviewHash) throw refused('approval_changed', 'The campaign changed after it was approved. Review it again.');
    const age = Date.parse(store.now()) - Date.parse(approval.decidedAt);
    if (!Number.isFinite(age) || age > APPROVAL_MAX_AGE_MS) throw refused('approval_expired', 'This approval is older than 10 minutes. Ask the owner again.');

    for (const channel of campaign.config.channels) assertCanPublish(store, campaign.projectId, channel);

    // Use the approval up (single use). The store checks the text and limits once more.
    store.useApproval(approvalId, { action: LAUNCH_ACTION, text: reviewText(campaign), limits: launchLimits(campaign), projectId: campaign.projectId, maxAgeMs: APPROVAL_MAX_AGE_MS });
    store.updateCampaign(campaignId, { stage: 'launched-mock' }, actor, 'campaign.launch', { mock: true, approvalId });
    const mockLaunchId = store.insertMockLaunch({
      campaignId, approvalId,
      summary: { mock: true, version: campaign.version, channels: campaign.config.channels, plannedSpend: campaign.config.plannedSpend, currency: campaign.config.budget.currency },
    });
    return {
      campaignId, stage: 'launched-mock', mock: true, mockLaunchId, plannedSpend: campaign.config.plannedSpend,
      message: 'Mock launch only. Nothing was published and no money was spent.',
    };
  }));
}

export function cancel(store, campaignId, actor = 'owner') {
  return guarded(() => store.transaction(() => {
    const campaign = get(store, campaignId);
    assertMove(campaign, 'cancelled');
    store.updateCampaign(campaignId, { stage: 'cancelled', reviewHash: null }, actor, 'campaign.cancel', {});
    return get(store, campaignId);
  }));
}
