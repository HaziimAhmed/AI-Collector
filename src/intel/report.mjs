// Automated Reports: turns the results of the other modules into one readable
// report (text for people, an object for programs). Every part is optional and a
// missing part says so. Parts are checked by type before they are used.
// The report is returned, never saved: the caller decides where it goes.

import { redact, removeUnseenLinks } from './safe.mjs';
import { IntelError, Check, assertOk } from './contract.mjs';
import { allFindings, validateResearchOutput } from './research.mjs';

export const TYPE = 'ai-collector-report';
export const VERSION = 1;
const PARTS = {
  research: 'ai-collector-audience-research',
  plan: 'ai-collector-meta-audience-plan',
  competitors: 'ai-collector-competitor-analysis',
  leadQuality: 'ai-collector-lead-quality',
  recommendations: 'ai-collector-campaign-recommendations',
};

const pct = (n) => (n === null || n === undefined ? 'n/a' : `${Math.round(n * 100)}%`);
const line = (f) => `- [${f.label}${f.confidence ? `, ${f.confidence}` : ''}] ${f.statement}${f.downgraded ? ` (weakened: ${f.downgraded})` : ''}`;

export function buildReport(parts, { title = 'Marketing intelligence report', now = new Date() } = {}) {
  const check = new Check();
  if (!check.object(parts, 'parts', Object.keys(PARTS))) assertOk(check, 'The report input');
  for (const [key, type] of Object.entries(PARTS)) {
    if (parts[key] !== undefined && parts[key]?.type !== type) check.fail(`parts.${key}`, `is not a "${type}" result`);
  }
  assertOk(check, 'The report input');
  if (parts.research) assertOk(validateResearchOutput(parts.research, { now }), 'The research document');
  if (typeof title !== 'string' || !title.trim() || title.length > 150) throw new IntelError('The report title must be 1 to 150 letters.');

  const { research: r, plan, competitors: c, leadQuality: q, recommendations: rec } = parts;
  const out = [];
  const missing = [];
  const add = (...lines) => out.push(...lines);
  const section = (heading, available, body, reason) => {
    add('', `## ${heading}`);
    if (available) body(); else { add(`_Not available: ${reason}_`); missing.push(heading); }
  };

  add(`# ${title}`, '', `Generated ${now.toISOString()}. Every statement carries a label. Advice is not approval: nothing here was published, changed or spent.`);

  section('1. Summary', true, () => {
    if (r) {
      const all = allFindings(r);
      const counts = Object.fromEntries(['Verified Fact', 'Platform-Verified Option', 'Research-Based Inference', 'Unverified Assumption']
        .map((l) => [l, all.filter((f) => f.label === l).length]));
      add(`Market: ${r.input.market}. Geography: ${r.input.geography.join(', ')}. Objective: ${r.input.objective}.`,
        `Overall research confidence: **${r.overall.confidence}** (${r.overall.rationale})`,
        `Findings: ${Object.entries(counts).map(([l, n]) => `${n} ${l}`).join(', ')}; ${r.rejected.length} rejected.`);
      for (const w of r.warnings) add(`- Warning: ${w}`);
    } else add('No research was supplied.');
    add(`Parts included: ${Object.keys(PARTS).filter((k) => parts[k]).join(', ') || 'none'}.`);
  });

  section('2. Market overview', Boolean(r), () => { add(r.marketOverview.summary, ...r.marketOverview.findings.map(line)); }, 'no research');
  section('3. Segments', Boolean(r), () => { for (const s of r.segments) add(`### ${s.name}`, line(s)); }, 'no research');
  section('4. Pain points, motivations, interests', Boolean(r), () => {
    for (const [name, list] of [['Pain points', r.painPoints], ['Motivations', r.motivations], ['Interests and behaviours', r.interestsBehaviours]]) {
      add(`### ${name}`, ...(list.length ? list.map(line) : ['- none']));
    }
  }, 'no research');
  section('5. Meta targeting options', Boolean(r), () => {
    for (const o of r.metaTargetingOptions) add(`- ${o.optionName} (${o.optionType}): ${o.label}; ${o.status === 'verified' ? 'verified' : 'TO VERIFY in Ads Manager before use'}`);
    if (!r.metaTargetingOptions.length) add('- none');
    add('', '### Exclusions', ...(r.exclusions.length ? r.exclusions.map(line) : ['- none']));
  }, 'no research');
  section('6. Competitors', Boolean(c), () => {
    add(`Coverage: ${c.coverage}.`);
    for (const x of c.competitors) add(`### ${x.name}`, ...x.observations.map((o) => `- [${o.label}] (${o.theme}) ${o.statement}`));
    add(`Shared themes: ${c.sharedThemes.map((t) => t.theme).join(', ') || 'none'}. Not seen in the sample: ${c.unclaimedOwnThemes.join(', ') || 'none'}.`, ...c.warnings.map((w) => `- ${w}`));
  }, 'no competitor data was supplied');
  section('7. Audience test proposals', Boolean(plan), () => {
    for (const a of plan.adSets) {
      add(`### ${a.name} (${a.readyToBuild ? 'ready to build, after owner approval' : 'not ready'})`, a.hypothesis,
        ...a.options.map((o) => `- ${o.name} (${o.type}): ${o.status}`), ...a.blockers.map((b) => `- Blocker: ${b}`), `Stop rule: ${a.stopRule}`);
    }
    add(...plan.warnings.map((w) => `- ${w}`));
  }, 'no audience plan');
  section('8. Lead quality', Boolean(q), () => {
    for (const s of q.adSets) {
      add(`- ${s.adSet}: ${s.qualified} of ${s.decided} decided leads qualified (${pct(s.qualifiedRate)}${s.interval ? `, range ${pct(s.interval[0])} to ${pct(s.interval[1])}` : ''}); ${s.verdict}${s.costPerQualified !== null ? `; cost per qualified lead ${s.costPerQualified}` : ''}.`);
    }
    add(...q.warnings.map((w) => `- ${w}`));
  }, 'no lead data');
  section('9. Recommendations (each needs the owner\'s approval)', Boolean(rec), () => {
    for (const x of rec.recommendations) add(`- **${x.type.toUpperCase()}** ${x.subject}: ${x.reason} (confidence ${x.confidence}). ${x.why}`);
    add('', rec.approval.note);
  }, 'no recommendations');
  section('10. Testing recommendations from research', Boolean(r), () => {
    for (const t of r.testingRecommendations) add(`- ${t.hypothesis} Test: ${t.test} Stop: ${t.stopRule}`);
  }, 'no research');
  section('11. Rejected findings', Boolean(r), () => {
    for (const x of r.rejected) add(`- ${x.section}: "${x.statement}" (${x.reason})`);
    if (!r.rejected.length) add('- none');
  }, 'no research');

  const sources = [...(r?.sources ?? []), ...(c?.sources ?? [])];
  section('12. Sources', true, () => {
    for (const s of sources) add(`- ${s.title}, ${s.publisher}, ${s.kind}${s.url ? `, ${s.url}` : ''}, retrieved ${s.retrievedAt}`);
    if (!sources.length) add('- none');
  });

  const urls = new Set(sources.map((s) => s.url).filter(Boolean));
  const markdown = removeUnseenLinks(redact(out.join('\n')), urls);
  return { type: TYPE, version: VERSION, generatedAt: now.toISOString(), title, missingSections: missing, markdown, parts: Object.keys(PARTS).filter((k) => parts[k]) };
}
