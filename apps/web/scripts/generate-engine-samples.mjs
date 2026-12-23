// Generates the app's engine sample outputs (src/api/engine-samples/engine-samples.json).
//
// It runs the REAL engine code (read-only, from this repository) on the app's
// invented demo inputs (src/api/mock/demo-inputs.ts), with PLACEHOLDER agents:
//   - the research "provider" returns fixed invented findings;
//   - the orchestrator "runner" returns fixed results, never an AI answer.
// No network, no AI provider, no Meta, no file outside this app is written.
// Every output is labelled engine-placeholder and live: false.
//
//   node scripts/generate-engine-samples.mjs          write the file
//   node scripts/generate-engine-samples.mjs --check  fail if the saved file is out of date
//
// Deterministic: a fixed clock (DEMO_NOW), fixed inputs and sorted output.

import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { engineFingerprint } from './engine-fingerprint.mjs';

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ENGINE = process.env.AI_COLLECTOR_ENGINE ? resolve(process.env.AI_COLLECTOR_ENGINE) : resolve(APP, '../..');
const OUT = resolve(APP, 'src/api/engine-samples/engine-samples.json');
const check = process.argv.includes('--check');

if (!existsSync(resolve(ENGINE, 'src/intel/contract.mjs'))) {
  console.error(`ENGINE REPOSITORY MISSING at ${ENGINE}: cannot generate engine samples.`);
  process.exit(2);
}

const engine = (rel) => import(pathToFileURL(resolve(ENGINE, rel)).href);
const demo = await import(pathToFileURL(resolve(APP, 'src/api/mock/demo-inputs.ts')).href);

const { runAudienceResearch } = await engine('src/intel/research.mjs');
const { proposeAudienceTests } = await engine('src/intel/meta-tests.mjs');
const { analyzeCompetitors } = await engine('src/intel/competitors.mjs');
const { analyzeLeadQuality } = await engine('src/intel/leads.mjs');
const { buildRecommendations } = await engine('src/intel/recommend.mjs');
const { buildReport } = await engine('src/intel/report.mjs');
const { run: runTask } = await engine('src/orchestration/orchestrator.mjs');
const { ROLES, TASKS } = await engine('src/orchestration/registry.mjs');
const { POLICY } = await engine('engine/policy.mjs');
const adsMetrics = await engine('src/modules/ads/metrics.js');
const adsRules = await engine('src/modules/ads/rules.js');

if (POLICY.approvedStage >= 2) {
  console.error('The engine reports an approved stage of 2 or more. Samples are generated only at Stage 1.');
  process.exit(3);
}

const fingerprint = engineFingerprint(ENGINE);
const now = new Date(demo.DEMO_NOW);
const clone = (v) => JSON.parse(JSON.stringify(v));

/** Every output is wrapped with its honest label. */
const sample = (producedBy, data) => ({ kind: 'engine-placeholder', live: false, producedBy, data });

// 1. Research: the placeholder provider returns the invented findings.
const placeholderProvider = async () => clone(demo.RAW_RESEARCH);
const research = await runAudienceResearch(clone(demo.DEMO_INPUT), placeholderProvider, { now });

// 2. Audience test plans for every ad-set limit, with and without a target cost.
const plans = {};
for (let maxAdSets = 1; maxAdSets <= 6; maxAdSets += 1) {
  for (const targetCost of [demo.TARGET_COST, undefined]) {
    const key = `${maxAdSets}:${targetCost ?? 'none'}`;
    plans[key] = sample('proposeAudienceTests', proposeAudienceTests(research, { maxAdSets, ...(targetCost ? { targetCost } : {}), now }));
  }
}
const plan = plans[`4:${demo.TARGET_COST}`].data;

// 3. Competitors, lead quality and recommendations from the invented inputs.
const competitors = analyzeCompetitors(clone(demo.COMPETITOR_INPUT), { now });
// The demo campaign is a lead campaign: Ads Manager rows carry their result kind.
const adRows = demo.generateAdRows(demo.generateDaily(30)).map((r) => ({ ...r, kind: 'lead' }));
const leadInput = { leads: demo.generateLeads(), spend: adRows.map((r) => ({ adSet: r.adset, amount: r.spend ?? 0 })) };
const leadQuality = analyzeLeadQuality(leadInput, { now });
const leadQualityEmpty = analyzeLeadQuality({ leads: [] }, { now });
const recommendations = buildRecommendations({ plan, adRows, leadQuality, targetCost: demo.TARGET_COST }, { now });

// 4. Reports for the demo history.
const parts = { research, plan, competitors, leadQuality, recommendations };
const reports = {};
for (const r of demo.DEMO_RUNS) {
  reports[r.id] = sample('buildReport', buildReport(Object.fromEntries(r.parts.map((p) => [p, parts[p]])), { title: r.title, now: new Date(r.createdAt) }));
}

// 5. The chief orchestrator with the SAME offline stand-in runner the bridge uses
// (bridge/offline-runner.mjs), so the demo decision equals the engine-mode decision.
const { createOfflineRunner } = await import(pathToFileURL(resolve(APP, 'bridge/offline-runner.mjs')).href);
const runnerModules = {
  registry: { ROLES }, research: { runAudienceResearch }, competitors: { analyzeCompetitors }, metaTests: { proposeAudienceTests },
  leads: { analyzeLeadQuality }, recommend: { buildRecommendations }, report: { buildReport },
};
const orchestration = {};
for (const task of Object.keys(TASKS).sort()) {
  const result = await runTask({
    task,
    ...(task === 'audience-plan' ? { brief: clone(demo.DEMO_INPUT) } : {}),
    ...(task === 'lead-review' ? { leads: leadInput.leads } : {}),
    runner: createOfflineRunner(runnerModules, demo, { task, now }), // marked offline: no AI, no cost
  });
  const { outputs, ...rest } = result; // the outputs are the samples above
  orchestration[task] = sample('orchestrator.run', rest);
}

// 6. Ad advice for the Performance page: the engine's ads rules on the demo rows of each range.
const adsAdvice = {};
for (const range of [7, 14, 30]) {
  adsAdvice[range] = sample('ads/rules.suggest+warnings', demo.generateAdRows(demo.generateDaily(range)).map((row) => {
    const ad = adsMetrics.adMetrics({ ...row, kind: 'lead' });
    return { adset: row.adset, ...adsRules.suggest(ad, demo.TARGET_COST), warnings: adsRules.warnings(ad) };
  }));
}

const doc = {
  about: {
    what: 'Engine sample outputs for the app demo. Generated by scripts/generate-engine-samples.mjs. Do not edit by hand.',
    kind: 'engine-placeholder',
    live: false,
    agents: 'placeholder (fixed answers; no AI provider, no web, no Meta)',
    inputs: 'invented demo inputs (src/api/mock/demo-inputs.ts)',
    engineFingerprint: fingerprint,
    engineApprovedStage: POLICY.approvedStage,
    clock: demo.DEMO_NOW,
  },
  research: sample('runAudienceResearch', research),
  plans,
  competitors: sample('analyzeCompetitors', competitors),
  leadQuality: sample('analyzeLeadQuality', leadQuality),
  leadQualityEmpty: sample('analyzeLeadQuality', leadQualityEmpty),
  recommendations: sample('buildRecommendations', recommendations),
  reports,
  orchestration,
  adsAdvice,
};

const text = `${JSON.stringify(doc, null, 2)}\n`;
if (check) {
  const saved = existsSync(OUT) ? readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') : '';
  if (saved !== text) {
    console.error('Engine samples are OUT OF DATE. Run: node scripts/generate-engine-samples.mjs');
    process.exit(1);
  }
  console.log(`Engine samples are up to date (engine ${fingerprint.slice(0, 12)}).`);
} else {
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, text);
  console.log(`Wrote ${OUT} (engine ${fingerprint.slice(0, 12)}, ${text.length} bytes).`);
}
