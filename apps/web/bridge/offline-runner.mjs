// The ONE offline stand-in runner for the engine orchestrator, used by both the
// bridge (/orchestrator/simulate) and scripts/generate-engine-samples.mjs, so the
// demo screens and engine mode show the same engine decision.
//
// Roles with an engine function run that function on the fixed invented inputs
// (owner decision Q6). Roles that need an AI model return an explicit, labelled
// placeholder: no AI is called, no copy is written, nothing costs money. The
// runner is marked offline, which the engine's approval gate requires.
// It imports nothing: the caller passes the engine modules (`a`) and the inputs.

const clone = (v) => JSON.parse(JSON.stringify(v));

/**
 * a: { registry: { ROLES }, research, competitors, metaTests, leads, recommend, report } (engine modules)
 * demo: the app's invented inputs (src/api/mock/demo-inputs.ts)
 */
export function createOfflineRunner(a, demo, { task, now = new Date() } = {}) {
  const cache = new Map();
  const once = async (key, make) => { if (!cache.has(key)) cache.set(key, await make()); return clone(cache.get(key)); };
  const adRows = demo.generateAdRows(demo.generateDaily(30)).map((r) => ({ ...r, kind: 'lead' }));
  const research = () => once('research', () => a.research.runAudienceResearch(clone(demo.DEMO_INPUT), async () => clone(demo.RAW_RESEARCH), { now }));
  const competitors = () => once('competitors', () => a.competitors.analyzeCompetitors(clone(demo.COMPETITOR_INPUT), { now }));
  const plan = () => once('plan', async () => a.metaTests.proposeAudienceTests(await research(), { targetCost: demo.TARGET_COST, now }));
  const leadQuality = () => once('leads', () => a.leads.analyzeLeadQuality({ leads: demo.generateLeads(), spend: adRows.map((r) => ({ adSet: r.adset, amount: r.spend ?? 0 })) }, { now }));
  const recommendations = () => once('recs', async () => a.recommend.buildRecommendations({ plan: await plan(), adRows, leadQuality: await leadQuality(), targetCost: demo.TARGET_COST }, { now }));
  const report = () => once('report', async () => a.report.buildReport({ research: await research(), plan: await plan(), competitors: await competitors(), leadQuality: await leadQuality(), recommendations: await recommendations() }, { now }));
  const byType = {
    'ai-collector-audience-research': research,
    'ai-collector-competitor-analysis': competitors,
    'ai-collector-meta-audience-plan': plan,
    'ai-collector-lead-quality': leadQuality,
    'ai-collector-campaign-recommendations': recommendations,
    'ai-collector-report': report,
  };
  const runner = async (id, { revision } = {}) => {
    const role = a.registry.ROLES[id];
    const type = role.outputType;
    if (byType[type]) return byType[type]();
    if (id === 'copywriter') return { type, placeholder: true, items: [`Placeholder caption, version ${revision ? revision.round + 1 : 1} (not written by an AI; Stage 2 is locked)`] };
    // QA asks for one revision of the placeholder copy in the audience-plan task, to show the review loop, then passes.
    if (id === 'qa' && task === 'audience-plan' && !revision) return { type, verdict: 'revise', issues: ['placeholder: tone'], placeholder: true };
    if (role.reviews) return { type, verdict: 'pass', issues: [], placeholder: true };
    return { type, ok: true, placeholder: true, note: `Placeholder ${id}: needs an AI model, not available at Stage 1.` };
  };
  return Object.assign(runner, { offline: true });
}
