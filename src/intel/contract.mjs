// The shared data contract of the Marketing Intelligence modules.
// Every module reads and writes plain objects checked by the functions here.
// Nothing in src/intel/ uses the network, an AI service or the disk.

export const LABELS = Object.freeze(['Verified Fact', 'Platform-Verified Option',
  'Research-Based Inference', 'Unverified Assumption']);
export const CONFIDENCE = Object.freeze(['low', 'medium', 'high']);
export const SOURCE_KINDS = Object.freeze(['official-meta', 'ads-manager', 'public-web', 'ad-library', 'owner-brief']);
export const SEVERITIES = Object.freeze(['minor', 'serious', 'blocking']);

// Official Meta pages (same rule as engine/results.mjs).
export const OFFICIAL = /^https:\/\/([a-z-]+\.)*(facebook\.com\/business|developers\.facebook\.com|transparency\.meta\.com|www\.meta\.com)\//i;

// Old foundation label -> new label. Conservative: nothing is upgraded.
// "Your information" is the owner's own statement, so it is a fact only about
// the owner's business and its source is the brief.
export const LEGACY_LABELS = Object.freeze({
  'Your information': 'Verified Fact',
  'Verified targeting option': 'Platform-Verified Option',
  'Research finding': 'Research-Based Inference',
  'AI hypothesis': 'Unverified Assumption',
  'Needs testing': 'Unverified Assumption',
});

export class IntelError extends Error {
  constructor(message, errors = []) {
    super(message);
    this.name = 'IntelError';
    this.errors = errors;
  }
}

export const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export const text = (v) => (typeof v === 'string' ? v.trim() : '');
export const isIsoTime = (v) => typeof v === 'string'
  && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/.test(v)
  && !Number.isNaN(Date.parse(v));

// Collects problems with a path, so a caller sees everything wrong at once.
export class Check {
  constructor() { this.errors = []; }
  fail(path, message) { this.errors.push(`${path}: ${message}`); return false; }
  get ok() { return this.errors.length === 0; }
  object(value, path, allowed) {
    if (!isObject(value)) return this.fail(path, 'must be an object');
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) this.fail(`${path}.${key}`, 'unknown field');
    }
    return true;
  }
  string(value, path, { min = 1, max = 2000, optional = false } = {}) {
    if (value === undefined && optional) return true;
    if (typeof value !== 'string') return this.fail(path, 'must be text');
    const length = value.trim().length;
    if (length < min) return this.fail(path, min === 1 ? 'must not be empty' : `must be at least ${min} letters`);
    if (value.length > max) return this.fail(path, `must be at most ${max} letters`);
    return true;
  }
  oneOf(value, path, options) {
    return options.includes(value) || this.fail(path, `must be one of: ${options.join(', ')}`);
  }
  array(value, path, { min = 0, max = 200 } = {}) {
    if (!Array.isArray(value)) return this.fail(path, 'must be a list');
    if (value.length < min) return this.fail(path, `needs at least ${min} item(s)`);
    if (value.length > max) return this.fail(path, `has more than ${max} items`);
    return true;
  }
  time(value, path) {
    return isIsoTime(value) || this.fail(path, 'must be a date or time like 2026-12-11T10:00:00Z');
  }
  number(value, path, { min = -Infinity, max = Infinity, integer = false } = {}) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return this.fail(path, 'must be a number');
    if (value < min || value > max) return this.fail(path, `must be between ${min} and ${max}`);
    return !integer || Number.isInteger(value) || this.fail(path, 'must be a whole number');
  }
}

// Throws one IntelError that lists every problem.
export function assertOk(check, what) {
  if (!check.ok) throw new IntelError(`${what} is not valid: ${check.errors.slice(0, 8).join('; ')}`, check.errors);
}

// A finding is one claim. This is the unit all modules share.
export const FINDING_KEYS = ['id', 'statement', 'label', 'confidence', 'why', 'wrongIf', 'sourceIds', 'note', 'downgraded'];

export function checkFinding(check, f, path, sourceIds, keys = FINDING_KEYS) {
  if (!check.object(f, path, keys)) return;
  check.string(f.id, `${path}.id`, { max: 80 });
  check.string(f.statement, `${path}.statement`, { max: 600 });
  check.oneOf(f.label, `${path}.label`, LABELS);
  check.oneOf(f.confidence, `${path}.confidence`, CONFIDENCE);
  check.string(f.why, `${path}.why`, { max: 800 });
  check.string(f.wrongIf, `${path}.wrongIf`, { max: 800 });
  check.string(f.note, `${path}.note`, { optional: true, max: 400 });
  check.string(f.downgraded, `${path}.downgraded`, { optional: true, max: 400 });
  if (check.array(f.sourceIds, `${path}.sourceIds`, { max: 20 })) {
    f.sourceIds.forEach((id, i) => {
      if (!sourceIds.has(id)) check.fail(`${path}.sourceIds[${i}]`, `source "${id}" is not in the sources list`);
    });
    if (['Verified Fact', 'Platform-Verified Option', 'Research-Based Inference'].includes(f.label)
      && f.sourceIds.length === 0) check.fail(`${path}.sourceIds`, `${f.label} needs at least one source`);
  }
}

export const SOURCE_KEYS = ['id', 'kind', 'title', 'publisher', 'url', 'retrievedAt', 'seenBy', 'country'];

export function checkSource(check, s, path, now) {
  if (!check.object(s, path, SOURCE_KEYS)) return;
  check.string(s.id, `${path}.id`, { max: 80 });
  check.oneOf(s.kind, `${path}.kind`, SOURCE_KINDS);
  check.string(s.title, `${path}.title`, { max: 300 });
  check.string(s.publisher, `${path}.publisher`, { max: 200 });
  if (check.time(s.retrievedAt, `${path}.retrievedAt`) && Date.parse(s.retrievedAt) > now.getTime() + 60000) {
    check.fail(`${path}.retrievedAt`, 'is in the future');
  }
  if (s.kind === 'owner-brief') {
    check.string(s.url, `${path}.url`, { optional: true, max: 20 });
  } else if (s.kind === 'ads-manager') {
    if (s.seenBy !== 'owner') check.fail(`${path}.seenBy`, 'an Ads Manager source must be "owner"');
    check.string(s.country, `${path}.country`, { max: 100 });
  } else if (typeof s.url !== 'string' || !/^https:\/\/\S+$/.test(s.url)) {
    check.fail(`${path}.url`, 'must be an https link');
  } else if (s.kind === 'official-meta' && !OFFICIAL.test(s.url)) {
    check.fail(`${path}.url`, 'is not an official Meta page');
  }
}

// Numbers in claims. A figure needs a Verified Fact with a source.
export const HAS_STATISTIC = /\d+\s?%|\d[\d,.]{2,}|\b\d+\s?(x|times|million|billion|thousand|k)\b/i;

let counter = 0;
export const nextId = (prefix) => `${prefix}-${++counter}`;

// Converts one point from engine/results.mjs into a finding. Never upgrades:
// without a matching source in `sources` the finding becomes an Unverified Assumption.
export function fromLegacyPoint(point, { sources = [] } = {}) {
  let label = LEGACY_LABELS[point.label] ?? 'Unverified Assumption';
  const link = text(point.evidence?.link);
  let found = null;
  if (label === 'Verified Fact') found = sources.find((s) => s.kind === 'owner-brief');
  else if (label !== 'Unverified Assumption') found = sources.find((s) => link && s.url === link);
  let downgraded;
  if (label !== 'Unverified Assumption' && !found) {
    downgraded = `"${point.label}" had no matching source`;
    label = 'Unverified Assumption';
  }
  return {
    id: text(point.id) || nextId('f'),
    statement: text(point.statement),
    label,
    confidence: CONFIDENCE.includes(point.confidence) ? point.confidence : 'low',
    why: text(point.why) || 'Not stated.',
    wrongIf: text(point.wrongIf) || 'Not stated.',
    sourceIds: found ? [found.id] : [],
    ...(point.label === 'Needs testing' ? { note: 'needs a real test' } : {}),
    ...(downgraded ? { downgraded } : {}),
  };
}
