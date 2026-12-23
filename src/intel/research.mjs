// Stage 2: the Audience Research Engine.
// input (product, objective, market, geography, optional context)
//   -> a strictly validated research document.
// The engine never calls an AI service. The caller passes `provider`, a function
// that returns the raw sections (a stand-in in tests). Whatever it returns is
// checked, weakened or rejected here, so the rules do not depend on its honesty.

import { redact, removeUnseenLinks, linksIn } from './safe.mjs';
import {
  Check, IntelError, assertOk, checkFinding, checkSource, isObject, text,
  LABELS, CONFIDENCE, FINDING_KEYS, HAS_STATISTIC,
} from './contract.mjs';

export const TYPE = 'ai-collector-audience-research';
export const VERSION = 1;

export const INPUT_KEYS = ['product', 'objective', 'market', 'geography', 'context'];
const FINDING_SECTIONS = ['painPoints', 'motivations', 'interestsBehaviours', 'exclusions'];
const RAW_KEYS = ['marketOverview', 'segments', 'metaTargetingOptions', 'sources', 'testingRecommendations', 'overall', ...FINDING_SECTIONS];
const OUTPUT_KEYS = ['type', 'version', 'generatedAt', 'input', 'rejected', 'warnings', ...RAW_KEYS];
const SEGMENT_KEYS = [...FINDING_KEYS, 'name'];
const LINKED_KEYS = [...FINDING_KEYS, 'segmentIds'];
const OPTION_TYPES = ['interest', 'behavior', 'demographic', 'location', 'language', 'custom-audience', 'lookalike'];
const OPTION_KEYS = [...FINDING_KEYS, 'segmentIds', 'optionType', 'optionName', 'status'];
const TEST_KEYS = ['id', 'hypothesis', 'test', 'stopRule', 'relatedIds', 'label', 'confidence', 'requiresOwnerApproval'];
const SPECIFIC_OPTIONS = ['interest', 'behavior']; // only Ads Manager shows these exist in a country

// Rules section 4 (people and law): no targeting on these traits.
const SENSITIVE = /\b(religio\w*|muslim|christian|jewish|hindu|buddhist|church|mosque|ethnic\w*|race|racial|politic\w*|voter|party member|sexual orientation|gay|lesbian|lgbt\w*|transgender|disabilit\w*|disabled|diagnos\w*|medical condition|health condition|illness|disease|chronic|addict\w*|sexuality|immigra\w*|refugee\w*|cancer|diabetes|hiv|pregnan\w*|mental illness|trade union|criminal record)\b/i;
const SPECIAL_CATEGORY = /\b(housing|real estate|apartment|property|rent(al)?|mortgage|loan|credit|insurance|job|employment|hiring|recruit\w*|election|politic\w*)\b/i;

const LEVEL = { low: 0, medium: 1, high: 2 };
const weaker = (a, b) => (LEVEL[a] <= LEVEL[b] ? a : b);

// ---------- input ----------

export function validateResearchInput(input) {
  const check = new Check();
  if (check.object(input, 'input', INPUT_KEYS)) {
    for (const key of ['product', 'objective', 'market']) check.string(input[key], `input.${key}`, { max: 500 });
    check.string(input.context, 'input.context', { optional: true, max: 2000 });
    if (check.array(input.geography, 'input.geography', { min: 1, max: 20 })) {
      input.geography.forEach((g, i) => check.string(g, `input.geography[${i}]`, { max: 100 }));
    }
    for (const key of INPUT_KEYS) {
      const value = typeof input[key] === 'string' ? input[key] : (input[key] ?? []).join?.(' ') ?? '';
      if (redact(value) !== value) check.fail(`input.${key}`, 'contains an e-mail address or phone-like number; research uses no personal data');
    }
  }
  return check;
}

// The brief of src/modules/audience/answers.js -> research input.
export function briefToResearchInput(brief) {
  const places = String(brief?.buyerPlaces ?? '').split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);
  return {
    product: text(brief?.offer),
    objective: text(brief?.goal),
    market: text(brief?.buyerKnowledge) || text(brief?.offer),
    geography: places,
    ...(text(brief?.limits) ? { context: `Limits: ${text(brief.limits)}` } : {}),
  };
}

// ---------- structure ----------

function checkStructure(doc, now) {
  const check = new Check();
  if (!check.object(doc, 'research', OUTPUT_KEYS)) return check;
  if (doc.type !== TYPE) check.fail('research.type', `must be "${TYPE}"`);
  if (doc.version !== VERSION) check.fail('research.version', `must be ${VERSION}`);
  check.time(doc.generatedAt, 'research.generatedAt');
  check.errors.push(...validateResearchInput(doc.input).errors);

  const sourceIds = new Set();
  if (check.array(doc.sources, 'research.sources', { max: 100 })) {
    doc.sources.forEach((s, i) => {
      checkSource(check, s, `research.sources[${i}]`, now);
      if (sourceIds.has(s?.id)) check.fail(`research.sources[${i}].id`, 'is used twice');
      sourceIds.add(s?.id);
    });
  }
  const ids = new Set();
  const seen = (id, path) => { if (ids.has(id)) check.fail(path, `id "${id}" is used twice`); ids.add(id); };
  const segmentIds = new Set(Array.isArray(doc.segments) ? doc.segments.map((s) => s?.id) : []);

  const finding = (f, path, keys) => {
    if (!isObject(f)) return check.fail(path, 'must be an object');
    checkFinding(check, f, path, sourceIds, keys);
    seen(f.id, `${path}.id`);
    for (const [i, id] of (Array.isArray(f.segmentIds) ? f.segmentIds : []).entries()) {
      if (!segmentIds.has(id)) check.fail(`${path}.segmentIds[${i}]`, `segment "${id}" does not exist`);
    }
    if (f.segmentIds !== undefined) check.array(f.segmentIds, `${path}.segmentIds`, { max: 20 });
    return undefined;
  };

  if (check.object(doc.marketOverview, 'research.marketOverview', ['summary', 'findings'])) {
    check.string(doc.marketOverview.summary, 'research.marketOverview.summary', { max: 2000 });
    if (check.array(doc.marketOverview.findings, 'research.marketOverview.findings', { max: 30 })) {
      doc.marketOverview.findings.forEach((f, i) => finding(f, `research.marketOverview.findings[${i}]`, FINDING_KEYS));
    }
  }
  if (check.array(doc.segments, 'research.segments', { min: 1, max: 12 })) {
    doc.segments.forEach((s, i) => {
      finding(s, `research.segments[${i}]`, SEGMENT_KEYS);
      check.string(s?.name, `research.segments[${i}].name`, { max: 120 });
    });
  }
  for (const section of FINDING_SECTIONS) {
    if (check.array(doc[section], `research.${section}`, { max: 40 })) {
      doc[section].forEach((f, i) => finding(f, `research.${section}[${i}]`, LINKED_KEYS));
    }
  }
  if (check.array(doc.metaTargetingOptions, 'research.metaTargetingOptions', { max: 60 })) {
    doc.metaTargetingOptions.forEach((o, i) => {
      const path = `research.metaTargetingOptions[${i}]`;
      finding(o, path, OPTION_KEYS);
      check.oneOf(o?.optionType, `${path}.optionType`, OPTION_TYPES);
      check.string(o?.optionName, `${path}.optionName`, { max: 200 });
      check.oneOf(o?.status, `${path}.status`, ['verified', 'to-verify-in-ads-manager']);
    });
  }
  if (check.array(doc.testingRecommendations, 'research.testingRecommendations', { min: 1, max: 30 })) {
    doc.testingRecommendations.forEach((t, i) => {
      const path = `research.testingRecommendations[${i}]`;
      if (!check.object(t, path, TEST_KEYS)) return;
      check.string(t.id, `${path}.id`, { max: 80 });
      seen(t.id, `${path}.id`);
      check.string(t.hypothesis, `${path}.hypothesis`, { max: 600 });
      check.string(t.test, `${path}.test`, { max: 800 });
      check.string(t.stopRule, `${path}.stopRule`, { max: 600 });
      check.array(t.relatedIds, `${path}.relatedIds`, { max: 20 });
      if (t.label !== 'Unverified Assumption') check.fail(`${path}.label`, 'a test proposal is always an Unverified Assumption');
      check.oneOf(t.confidence, `${path}.confidence`, CONFIDENCE);
      if (t.requiresOwnerApproval !== true) check.fail(`${path}.requiresOwnerApproval`, 'must be true');
    });
  }
  if (check.object(doc.overall, 'research.overall', ['confidence', 'rationale'])) {
    check.oneOf(doc.overall.confidence, 'research.overall.confidence', CONFIDENCE);
    check.string(doc.overall.rationale, 'research.overall.rationale', { max: 800 });
  }
  check.array(doc.rejected, 'research.rejected', { max: 200 });
  check.array(doc.warnings, 'research.warnings', { max: 50 });
  return check;
}

// ---------- rules that look at meaning ----------

const kindsOf = (doc, f) => f.sourceIds.map((id) => doc.sources.find((s) => s.id === id)).filter(Boolean);
const geographyHas = (doc, country) => doc.input.geography.some((g) => g.toLowerCase() === String(country).toLowerCase());

// Why a finding's label is not allowed, or ''.
function labelProblem(doc, f, section) {
  const sources = kindsOf(doc, f);
  const kinds = sources.map((s) => s.kind);
  if (f.label === 'Verified Fact' && !sources.length) return 'Verified Fact without a source';
  if (f.label === 'Research-Based Inference'
    && !kinds.some((k) => ['public-web', 'ad-library', 'official-meta'].includes(k))) {
    return 'Research-Based Inference needs a public source';
  }
  if (f.label === 'Platform-Verified Option') {
    if (section !== 'metaTargetingOptions') return 'Platform-Verified Option is only for Meta targeting options';
    if (f.status !== 'verified') return 'not marked verified';
    if (SPECIFIC_OPTIONS.includes(f.optionType)) {
      if (!sources.some((s) => s.kind === 'ads-manager' && geographyHas(doc, s.country))) {
        return 'an interest or behavior is verified only by the owner in Ads Manager for the target country';
      }
    } else if (!kinds.some((k) => k === 'official-meta' || k === 'ads-manager')) {
      return 'needs an official Meta page or Ads Manager';
    }
  }
  return '';
}

const hasStatistic = (f) => HAS_STATISTIC.test(`${f.statement} ${f.name ?? ''}`);
const touchesSensitive = (f) => SENSITIVE.test(`${f.statement} ${f.name ?? ''} ${f.optionName ?? ''}`);

function checkInvariants(doc) {
  const check = new Check();
  const each = (section, list) => list.forEach((f, i) => {
    const path = `research.${section}[${i}]`;
    const problem = labelProblem(doc, f, section);
    if (problem) check.fail(`${path}.label`, problem);
    if (section === 'segments' && f.label !== 'Verified Fact' && hasStatistic(f)) check.fail(path, 'a number or statistic without a Verified Fact and source');
    if (touchesSensitive(f)) check.fail(path, 'targets or describes a sensitive trait');
    if (f.statement && redact(f.statement) !== f.statement) check.fail(path, 'contains personal data');
    if (section === 'metaTargetingOptions' && f.label !== 'Platform-Verified Option' && f.status === 'verified') {
      check.fail(`${path}.status`, 'only a Platform-Verified Option can be marked verified');
    }
  });
  each('marketOverview.findings', doc.marketOverview.findings);
  each('segments', doc.segments);
  for (const s of FINDING_SECTIONS) each(s, doc[s]);
  each('metaTargetingOptions', doc.metaTargetingOptions);

  const sourceUrls = new Set(doc.sources.map((s) => s.url).filter(Boolean));
  const allText = JSON.stringify([doc.marketOverview, doc.segments, FINDING_SECTIONS.map((s) => doc[s]), doc.metaTargetingOptions, doc.testingRecommendations]);
  for (const link of linksIn(allText)) {
    if (!sourceUrls.has(link)) check.fail('research', `link "${link}" is not in the sources list`);
  }
  if (LEVEL[doc.overall.confidence] > LEVEL[confidenceCap(doc)]) {
    check.fail('research.overall.confidence', `cannot be above ${confidenceCap(doc)} with this much unverified material`);
  }
  return check;
}

export function allFindings(doc) {
  return [...doc.marketOverview.findings, ...doc.segments, ...FINDING_SECTIONS.flatMap((s) => doc[s]), ...doc.metaTargetingOptions];
}

// The most confident the whole document may claim to be.
export function confidenceCap(doc) {
  const all = allFindings(doc);
  if (!all.length) return 'low';
  const weak = all.filter((f) => f.label === 'Unverified Assumption').length / all.length;
  return weak > 0.5 ? 'low' : weak > 0.25 ? 'medium' : 'high';
}

// ---------- repair: weaken or reject what the rules do not allow ----------

function clean(value, urls) {
  return removeUnseenLinks(typeof value === 'string' ? redact(value) : value, urls);
}
const scrub = (value, urls) => JSON.parse(JSON.stringify(value, (key, v) => (typeof v === 'string' ? clean(v, urls) : v)));

function repair(doc) {
  const urls = new Set(doc.sources.map((s) => s.url).filter(Boolean));
  const out = scrub(doc, urls);
  out.rejected = [];
  out.warnings = [];
  const reject = (section, f, reason) => out.rejected.push({ section, id: f.id, statement: f.statement ?? f.hypothesis ?? '', reason });

  const fixList = (section, list) => list.filter((f) => {
    if (touchesSensitive(f)) { reject(section, f, 'sensitive trait (rules, section 4)'); return false; }
    const problem = labelProblem(out, f, section);
    if (problem) {
      f.downgraded = problem;
      f.label = 'Unverified Assumption';
      f.confidence = 'low';
    }
    if (f.label !== 'Verified Fact' && hasStatistic(f)) { reject(section, f, 'a number without a Verified Fact and source'); return false; }
    if (section === 'metaTargetingOptions' && f.label !== 'Platform-Verified Option') f.status = 'to-verify-in-ads-manager';
    return true;
  });

  out.marketOverview.findings = fixList('marketOverview.findings', out.marketOverview.findings);
  out.segments = fixList('segments', out.segments);
  const kept = new Set(out.segments.map((s) => s.id));
  for (const s of FINDING_SECTIONS) out[s] = fixList(s, out[s]);
  out.metaTargetingOptions = fixList('metaTargetingOptions', out.metaTargetingOptions);
  for (const list of [...FINDING_SECTIONS.map((s) => out[s]), out.metaTargetingOptions]) {
    for (const f of list) if (f.segmentIds) f.segmentIds = f.segmentIds.filter((id) => kept.has(id));
  }

  out.overall.confidence = weaker(out.overall.confidence, confidenceCap(out));
  const joined = `${doc.input.product} ${doc.input.objective} ${doc.input.market} ${doc.input.context ?? ''}`;
  if (SPECIAL_CATEGORY.test(joined)) {
    out.warnings.push('This product may fall in a restricted advertising category in the target countries (for example housing, credit, employment). Targeting may be limited. Confirm with Meta policy or a professional; this system does not decide legal questions.');
  }
  if (!out.sources.length) out.warnings.push('No sources were supplied: every finding is an assumption.');
  if (out.rejected.length) out.warnings.push(`${out.rejected.length} finding(s) were rejected; see "rejected".`);
  return out;
}

// ---------- public API ----------

export function validateResearchOutput(doc, { now = new Date() } = {}) {
  const structure = checkStructure(doc, now);
  if (!structure.ok) return structure;
  return checkInvariants(doc);
}

// Builds and returns a valid research document, or throws IntelError.
export async function runAudienceResearch(input, provider, { now = new Date(), timeoutMs = 120000 } = {}) {
  assertOk(validateResearchInput(input), 'The research input');
  if (typeof provider !== 'function') throw new IntelError('A research provider function is needed.');
  const frozen = JSON.parse(JSON.stringify(input));
  let raw;
  let timer;
  try {
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timed out')), timeoutMs); });
    raw = await Promise.race([Promise.resolve().then(() => provider(frozen)), late]);
  } catch (error) {
    throw new IntelError(`The research provider failed: ${redact(String(error?.message ?? error)).slice(0, 200)}`);
  } finally {
    clearTimeout(timer);
  }
  if (!isObject(raw)) throw new IntelError('The research provider returned no object.');
  const extra = Object.keys(raw).filter((k) => !RAW_KEYS.includes(k));
  if (extra.length) throw new IntelError(`The research provider returned unknown fields: ${extra.join(', ')}`, extra);

  let copy;
  try { copy = JSON.parse(JSON.stringify(raw)); } catch { throw new IntelError('The research provider returned data that is not plain JSON.'); }
  const doc = {
    type: TYPE, version: VERSION, generatedAt: now.toISOString(), input: frozen,
    rejected: [], warnings: [], ...copy,
  };
  assertOk(checkStructure(doc, now), 'The research result');
  const repaired = repair(doc);
  assertOk(checkInvariants(repaired), 'The research result');
  return repaired;
}

export { LABELS };
