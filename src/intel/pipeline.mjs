// Runs the modules in order over one shared contract. Each module also works
// alone. A failing stage is recorded and the stages that do not depend on it
// still run. Nothing is read from or written to the disk or the network.

import { runAudienceResearch } from './research.mjs';
import { proposeAudienceTests } from './meta-tests.mjs';
import { analyzeCompetitors } from './competitors.mjs';
import { analyzeLeadQuality } from './leads.mjs';
import { buildRecommendations } from './recommend.mjs';
import { buildReport } from './report.mjs';
import { redact } from './safe.mjs';

const message = (error) => redact(String(error?.message ?? error)).slice(0, 300);

// parts: { input, provider, competitors?, leads?, adRows?, targetCost?, maxAdSets? }
export async function runPipeline(parts, { now = new Date(), title } = {}) {
  const results = {};
  const errors = [];
  const stage = async (name, fn) => {
    try { results[name] = await fn(); } catch (error) { errors.push({ stage: name, message: message(error) }); }
  };

  await stage('research', () => runAudienceResearch(parts.input, parts.provider, { now }));
  if (results.research) {
    await stage('plan', () => proposeAudienceTests(results.research, { targetCost: parts.targetCost, maxAdSets: parts.maxAdSets, now }));
  } else {
    errors.push({ stage: 'plan', message: 'skipped: it needs the research result' });
  }
  if (parts.competitors) await stage('competitors', () => analyzeCompetitors(parts.competitors, { now }));
  if (parts.leads) await stage('leadQuality', () => analyzeLeadQuality(parts.leads, { now }));
  await stage('recommendations', () => buildRecommendations({
    ...(results.plan ? { plan: results.plan } : {}),
    ...(parts.adRows ? { adRows: parts.adRows } : {}),
    ...(results.leadQuality ? { leadQuality: results.leadQuality } : {}),
    ...(parts.targetCost ? { targetCost: parts.targetCost } : {}),
  }, { now }));
  await stage('report', () => buildReport(results, { now, ...(title ? { title } : {}) }));
  return { results, errors, ok: errors.length === 0 };
}
