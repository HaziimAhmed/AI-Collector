// Step 3D (PROTOTYPE, isolated): the engine's offline analyzers behind the bridge.
//
// Every route calls the engine's own function; the bridge adds no business
// rule of its own. Nothing is stored, logged, sent on, or run live:
//   POST /analyze/competitors   analyzeCompetitors(input)
//   POST /analyze/leads         analyzeLeadQuality(input)
//   POST /analyze/performance   readReport(csv) | rows -> adMetrics, totals, byCampaign, suggest, warnings
//   POST /plan/audience         proposeAudienceTests(research, { targetCost, maxAdSets })
//   POST /recommend             buildRecommendations({ plan, adRows, leadQuality, targetCost })
//   POST /report                buildReport(parts, { title })
//   POST /research              423: running research needs a live provider (Stage 2)
//   POST /orchestrator/simulate run({ task }) with the fixed invented brief and the offline runner
// Answers: { engineFunction, live: false, result } or an error with the engine's own messages.

import { loadDemoInputs as demoInputs } from './engine-access.mjs';
import { createOfflineRunner } from './offline-runner.mjs';

const MAX_ERRORS = 50;
const MAX_ERROR_CHARS = 300;
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu;
const LONG_NUMBER = /\+?\p{Nd}(?:[\s().-]?\p{Nd}){9,}/gu;
const tidy = (t) => String(t).replace(EMAIL, '[email]').replace(LONG_NUMBER, '[number]').slice(0, MAX_ERROR_CHARS);
const clone = (v) => JSON.parse(JSON.stringify(v));

export class RouteError extends Error {
  constructor(status, code, message, details = []) { super(message); this.status = status; this.code = code; this.details = details; }
}

// The privacy guard's own refusal wording (engine leads/gateway, store). Matched on the
// engine's fixed texts, which carry no values: the values were masked before this point.
const PRIVACY_REFUSAL = /personal data|no names, phones or e-mails|holds an e-mail address, a long number|or a secret/i;
/** True when a 400 refusal came from the privacy guard (personal data or a secret). */
export const isPrivacyRefusal = (error) => error instanceof RouteError && error.status === 400
  && [error.message, ...(Array.isArray(error.details) ? error.details : [])].some((t) => PRIVACY_REFUSAL.test(String(t)));

/** Engine refusals (IntelError) become 400 with the engine's own reasons, tidied. */
function engineCall(fn) {
  try { return fn(); } catch (error) {
    if (error?.name === 'IntelError') {
      const list = Array.isArray(error.errors) ? error.errors : [];
      throw new RouteError(400, 'invalid-input', tidy(error.message), list.slice(0, MAX_ERRORS).map(tidy));
    }
    throw error;
  }
}

const only = (body, keys) => {
  const extra = Object.keys(body).filter((k) => !keys.includes(k));
  if (extra.length) throw new RouteError(400, 'invalid-input', 'Unknown fields.', extra.slice(0, 20).map((k) => `body.${tidy(k).slice(0, 60)}: unknown field`));
};

/** Performance: the engine's ads module, composed exactly as its own page does. */
function analyzePerformance(a, body) {
  only(body, ['csv', 'rows', 'targetCost']);
  if ((body.csv === undefined) === (body.rows === undefined)) throw new RouteError(400, 'invalid-input', 'Send either csv (an Ads Manager export) or rows.');
  if (body.targetCost !== undefined && !(typeof body.targetCost === 'number' && body.targetCost > 0 && Number.isFinite(body.targetCost))) throw new RouteError(400, 'invalid-input', 'targetCost must be a positive number.');
  let rows;
  let currency = '';
  if (body.csv !== undefined) {
    if (typeof body.csv !== 'string') throw new RouteError(400, 'invalid-input', 'csv must be text.');
    const read = a.adsReport.readReport(body.csv);
    if (read.error) throw new RouteError(400, 'invalid-input', read.error === 'missing' ? 'The export is missing required columns.' : 'The export is empty.', (read.missing ?? []).map((m) => `column: ${m}`));
    rows = read.rows;
    currency = read.currency;
  } else {
    if (!Array.isArray(body.rows) || body.rows.length > 5000) throw new RouteError(400, 'invalid-input', 'rows must be a list of at most 5000 Ads Manager rows.');
    for (const [i, r] of body.rows.entries()) {
      if (!r || typeof r !== 'object' || typeof r.campaign !== 'string' || !(r.spend === null || Number.isFinite(r.spend)) || !(r.results === null || Number.isFinite(r.results))) {
        throw new RouteError(400, 'invalid-input', `rows[${i}] is not an Ads Manager row (campaign, spend, results needed).`);
      }
    }
    rows = clone(body.rows);
  }
  const filled = a.adsMetrics.fillKinds(rows).map(a.adsMetrics.adMetrics);
  const target = body.targetCost;
  return {
    type: 'ai-collector-app-performance-view', // a view composed of engine functions; not an engine contract
    version: 1,
    currency,
    rows: filled.map((r) => ({ ...r, suggestion: a.adsRules.suggest(r, target), warnings: a.adsRules.warnings(r) })),
    totals: a.adsMetrics.totals(filled),
    byCampaign: a.adsMetrics.byCampaign(filled),
    byKind: a.adsMetrics.byKind(filled),
    rules: { ...a.adsRules.LIMITS },
    targetCost: target ?? null,
  };
}

/**
 * A lead outcomes file as CSV (columns id, adSet, receivedAt, outcome; every other
 * column is one answer, e.g. budgetFit, timeline) is read with the engine's own CSV
 * reader and handed to analyzeLeadQuality, which checks every value itself.
 */
export function leadsFromCsv(a, body) {
  if (!body || typeof body !== 'object' || body.csv === undefined) return body;
  only(body, ['csv', 'spend', 'minSample']);
  if (typeof body.csv !== 'string' || !body.csv.trim()) throw new RouteError(400, 'invalid-input', 'csv must be the text of a lead outcomes file.');
  const [head = [], ...rows] = a.adsReport.parseCsv(body.csv).filter((r) => r.some((c) => String(c).trim() !== ''));
  const cols = head.map((h) => String(h).trim());
  const missing = ['id', 'adSet', 'receivedAt', 'outcome'].filter((c) => !cols.includes(c));
  if (missing.length) throw new RouteError(400, 'invalid-input', 'The lead file is missing columns.', missing.map((c) => `missing column: ${c}`));
  if (rows.length > 20000) throw new RouteError(400, 'invalid-input', 'The lead file has more than 20000 rows.');
  const leads = rows.map((r) => {
    const lead = { answers: {} };
    cols.forEach((c, i) => {
      const v = String(r[i] ?? '').trim();
      if (['id', 'adSet', 'receivedAt', 'outcome'].includes(c)) lead[c] = v;
      else if (c && v !== '') lead.answers[c] = v;
    });
    return lead;
  });
  const { csv, ...rest } = body;
  return { ...rest, leads };
}

export function createAnalyzeRoutes(a, facts) {
  const now = () => new Date();
  return {
    '/analyze/competitors': (body) => ({ engineFunction: 'analyzeCompetitors', result: engineCall(() => a.competitors.analyzeCompetitors(body, { now: now() })) }),
    '/analyze/leads': (body) => ({ engineFunction: 'analyzeLeadQuality', result: engineCall(() => a.leads.analyzeLeadQuality(leadsFromCsv(a, body), { now: now() })) }),
    '/analyze/performance': (body) => ({ engineFunction: 'ads/report+metrics+rules', result: analyzePerformance(a, body) }),
    '/plan/audience': (body) => {
      only(body, ['research', 'targetCost', 'maxAdSets']);
      const options = { ...(body.targetCost !== undefined ? { targetCost: body.targetCost } : {}), ...(body.maxAdSets !== undefined ? { maxAdSets: body.maxAdSets } : {}), now: now() };
      return { engineFunction: 'proposeAudienceTests', result: engineCall(() => a.metaTests.proposeAudienceTests(body.research, options)) };
    },
    '/recommend': (body) => ({ engineFunction: 'buildRecommendations', result: engineCall(() => a.recommend.buildRecommendations(body, { now: now() })) }),
    '/report': (body) => {
      only(body, ['parts', 'title']);
      if (body.title !== undefined && (typeof body.title !== 'string' || body.title.length > 200)) throw new RouteError(400, 'invalid-input', 'title must be text of at most 200 letters.');
      return { engineFunction: 'buildReport', result: engineCall(() => a.report.buildReport(body.parts, { ...(body.title ? { title: body.title } : {}), now: now() })) };
    },
    '/research': (body) => {
      const check = a.research.validateResearchInput(body);
      if (!check.ok) throw new RouteError(400, 'invalid-input', 'The research input is not valid.', check.errors.slice(0, MAX_ERRORS).map(tidy));
      throw new RouteError(423, 'locked', `Running research needs a live provider (Stage 2). The engine's approved stage is ${facts.approvedStage}. Nothing was run.`);
    },
    '/orchestrator/simulate': async (body) => {
      only(body, ['task']);
      if (!Object.hasOwn(a.registry.TASKS, body.task)) throw new RouteError(400, 'invalid-input', 'Unknown task.', Object.keys(a.registry.TASKS).map((t) => `allowed: ${t}`));
      const task = body.task;
      const demo = await demoInputs();
      const { DEMO_INPUT, generateLeads } = demo;
      const result = await a.orchestrator.run({
        task,
        ...(task === 'audience-plan' ? { brief: clone(DEMO_INPUT) } : {}),
        ...(task === 'lead-review' ? { leads: generateLeads() } : {}),
        runner: createOfflineRunner(a, demo, { task }), // the shared offline stand-ins (marked offline): no AI, no cost
      });
      const { outputs, ...rest } = result;
      return { engineFunction: 'orchestrator.run', result: { ...rest, inputs: 'fixed invented brief (owner decision Q6)', outputTypes: Object.fromEntries(Object.entries(outputs ?? {}).map(([k, v]) => [k, v?.type ?? null])) } };
    },
  };
}
