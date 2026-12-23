// Competitor Analysis. It organises observations that someone actually made
// (from the Ad Library, public pages, or the owner). It never invents a
// competitor, a claim, an ad or a number. No competitor in, nothing out.

import { redact, removeUnseenLinks } from './safe.mjs';
import {
  Check, IntelError, assertOk, checkSource, isObject, LABELS, CONFIDENCE, HAS_STATISTIC,
} from './contract.mjs';

export const TYPE = 'ai-collector-competitor-analysis';
export const VERSION = 1;
const OBS_KEYS = ['id', 'statement', 'theme', 'label', 'confidence', 'sourceIds'];
const COMPETITOR_KEYS = ['name', 'observations'];
const INPUT_KEYS = ['competitors', 'sources', 'ownThemes'];
const SOURCE_OK = ['ad-library', 'public-web', 'owner-brief', 'official-meta'];

export function validateCompetitorInput(input, { now = new Date() } = {}) {
  const check = new Check();
  if (!check.object(input, 'input', INPUT_KEYS)) return check;
  const ids = new Set();
  if (check.array(input.sources, 'input.sources', { max: 100 })) {
    input.sources.forEach((s, i) => {
      checkSource(check, s, `input.sources[${i}]`, now);
      if (s?.kind && !SOURCE_OK.includes(s.kind)) check.fail(`input.sources[${i}].kind`, 'competitor facts come from the Ad Library, public pages or the owner');
      ids.add(s?.id);
    });
  }
  check.array(input.ownThemes, 'input.ownThemes', { max: 30 });
  (Array.isArray(input.ownThemes) ? input.ownThemes : []).forEach((t, i) => check.string(t, `input.ownThemes[${i}]`, { max: 80 }));
  if (check.array(input.competitors, 'input.competitors', { max: 20 })) {
    const seen = new Set();
    input.competitors.forEach((c, i) => {
      const path = `input.competitors[${i}]`;
      if (!check.object(c, path, COMPETITOR_KEYS)) return;
      check.string(c.name, `${path}.name`, { max: 120 });
      if (seen.has(c.name)) check.fail(`${path}.name`, 'is listed twice');
      seen.add(c.name);
      if (check.array(c.observations, `${path}.observations`, { max: 40 })) {
        c.observations.forEach((o, j) => {
          const p = `${path}.observations[${j}]`;
          if (!check.object(o, p, OBS_KEYS)) return;
          check.string(o.id, `${p}.id`, { max: 80 });
          check.string(o.statement, `${p}.statement`, { max: 500 });
          check.string(o.theme, `${p}.theme`, { max: 80 });
          check.oneOf(o.label, `${p}.label`, LABELS);
          check.oneOf(o.confidence, `${p}.confidence`, CONFIDENCE);
          if (check.array(o.sourceIds, `${p}.sourceIds`, { max: 10 })) {
            o.sourceIds.forEach((id) => { if (!ids.has(id)) check.fail(`${p}.sourceIds`, `source "${id}" is not listed`); });
          }
        });
      }
    });
  }
  return check;
}

const norm = (s) => s.trim().toLowerCase();

export function analyzeCompetitors(input, { now = new Date() } = {}) {
  assertOk(validateCompetitorInput(input, { now }), 'The competitor input');
  const urls = new Set(input.sources.map((s) => s.url).filter(Boolean));
  const tidy = (s) => removeUnseenLinks(redact(s), urls);
  const rejected = [];
  const warnings = [];

  const competitors = input.competitors.map((c) => {
    const observations = [];
    for (const o of c.observations) {
      const kinds = o.sourceIds.map((id) => input.sources.find((s) => s.id === id)?.kind);
      let label = o.label;
      let note;
      if (label === 'Platform-Verified Option') { label = 'Unverified Assumption'; note = 'a competitor observation cannot be a Platform-Verified Option'; }
      if ((label === 'Verified Fact' || label === 'Research-Based Inference') && !o.sourceIds.length) { label = 'Unverified Assumption'; note = 'no source'; }
      if (label === 'Research-Based Inference' && !kinds.some((k) => k !== 'owner-brief')) { label = 'Unverified Assumption'; note = 'no public source'; }
      if (HAS_STATISTIC.test(o.statement) && label !== 'Verified Fact') {
        rejected.push({ competitor: c.name, id: o.id, reason: 'a number without a Verified Fact and source' });
        continue;
      }
      observations.push({ ...o, statement: tidy(o.statement), label, ...(note ? { downgraded: note } : {}) });
    }
    return { name: c.name, observations };
  });

  // Only sourced observations count toward themes. Assumptions are listed, not used.
  const usable = (o) => o.label !== 'Unverified Assumption';
  const byTheme = new Map();
  for (const c of competitors) {
    for (const o of c.observations.filter(usable)) {
      const key = norm(o.theme);
      if (!byTheme.has(key)) byTheme.set(key, new Set());
      byTheme.get(key).add(c.name);
    }
  }
  const themes = [...byTheme].map(([theme, names]) => ({ theme, competitors: [...names].sort() })).sort((a, b) => a.theme.localeCompare(b.theme));
  const sharedThemes = themes.filter((t) => t.competitors.length >= 2);
  const unclaimedOwnThemes = input.ownThemes.filter((t) => !byTheme.has(norm(t)));

  const withEvidence = competitors.filter((c) => c.observations.some(usable)).length;
  const coverage = !competitors.length ? 'none' : withEvidence === competitors.length ? 'all-with-evidence' : 'partial';
  if (!competitors.length) warnings.push('No competitors were supplied. Nothing was analysed and nothing was invented.');
  if (competitors.length && withEvidence < competitors.length) warnings.push(`${competitors.length - withEvidence} competitor(s) have no sourced observation.`);
  if (unclaimedOwnThemes.length) warnings.push('"Unclaimed" means not seen in the sample supplied. It is not proof that no competitor uses the theme.');
  if (rejected.length) warnings.push(`${rejected.length} observation(s) were rejected.`);

  return {
    type: TYPE, version: VERSION, generatedAt: now.toISOString(), coverage,
    competitors, themes, sharedThemes, unclaimedOwnThemes, sources: input.sources, rejected, warnings,
  };
}
