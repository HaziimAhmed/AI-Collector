// Checks what an agent returns. The rules on labels and evidence are enforced
// here, so they do not depend on the agent obeying them.

export const LABELS = ['Your information', 'Verified targeting option', 'Research finding',
  'AI hypothesis', 'Needs testing'];
const WEAK = ['AI hypothesis', 'Needs testing'];
const SEVERITIES = ['minor', 'serious', 'blocking'];
const OFFICIAL = /^https:\/\/([a-z-]+\.)*(facebook\.com\/business|developers\.facebook\.com|transparency\.meta\.com|www\.meta\.com)\//i;

import { removeUnseenLinks } from './guard.mjs';

const text = (value) => (typeof value === 'string' ? value.trim() : '');
const list = (value) => (Array.isArray(value) ? value : []);

function proven(label, evidence, brief) {
  const link = text(evidence?.link);
  const dated = /^\d{4}-\d{2}-\d{2}/.test(text(evidence?.date));
  if (label === 'Your information') return Boolean(text(brief?.[evidence?.brief]));
  if (label === 'Research finding') return /^https?:\/\/\S+$/.test(link) && Boolean(text(evidence.date));
  if (label === 'Verified targeting option') return OFFICIAL.test(link) && dated;
  return true;
}

// Returns the tidy result, or throws if the reply cannot be used.
export function readResult(reply, { agent, brief, id, seen, pagesReadable = true }) {
  const start = reply.indexOf('{');
  const end = reply.lastIndexOf('}');
  let raw;
  try {
    raw = JSON.parse(reply.slice(start, end + 1));
  } catch {
    throw new Error(`${agent} did not return readable JSON.`);
  }
  if (!text(raw.summary) || !Array.isArray(raw.points)) {
    throw new Error(`${agent} returned no summary or points.`);
  }

  const points = raw.points.filter((p) => text(p?.statement)).map((p, index) => {
    let label = LABELS.includes(p.label) ? p.label : 'AI hypothesis';
    let note = label === p.label ? '' : 'unknown label';
    const link = text(p.evidence?.link);
    const sourced = label === 'Research finding' || label === 'Verified targeting option';
    if (!proven(label, p.evidence, brief)) {
      note = `"${label}" without the required evidence`;
    } else if (sourced && seen && !seen.has(link)) {
      note = 'the link was in no search result of this run';
    } else if (label === 'Verified targeting option' && !pagesReadable) {
      note = 'the official page could not be opened';
    }
    if (note) label = 'AI hypothesis';
    return {
      id: `${id}-${index + 1}`,
      statement: text(p.statement),
      label,
      why: text(p.why),
      evidence: p.evidence ?? {},
      confidence: ['low', 'medium', 'high'].includes(p.confidence) ? p.confidence : 'low',
      wrongIf: text(p.wrongIf),
      ...(note ? { downgraded: note } : {}),
    };
  });

  const result = {
    agent, summary: text(raw.summary), points,
    openQuestions: list(raw.openQuestions).map(text).filter(Boolean),
    data: raw.data && typeof raw.data === 'object' ? raw.data : {},
  };
  if (agent === 'challenger') {
    result.objections = list(raw.objections).filter((o) => text(o?.objection)).map((o) => ({
      pointId: text(o.pointId), objection: text(o.objection), needed: text(o.needed),
      severity: SEVERITIES.includes(o.severity) ? o.severity : 'serious',
    }));
  }
  if (agent === 'verifier') result.changes = list(raw.changes);
  return seen ? removeUnseenLinks(result, seen) : result;
}

// The verifier may remove a point or weaken its label, never strengthen it.
export function applyChanges(results, changes, { pagesReadable = true } = {}) {
  const byId = new Map(changes.filter((c) => c?.pointId).map((c) => [c.pointId, c]));
  const applied = [];
  for (const result of results) {
    result.points = result.points.filter((point) => {
      const change = byId.get(point.id);
      if (!change) return true;
      if (change.action === 'remove') {
        applied.push({ ...change, statement: point.statement });
        return false;
      }
      if (change.action === 'relabel' && WEAK.includes(change.label)) {
        point.label = change.label;
        applied.push(change);
      } else if (change.action === 'confirm' || change.action === 'unverifiable') {
        // Without opening pages, nothing is fully confirmed.
        point.checked = change.action === 'confirm' && !pagesReadable
          ? 'search results only' : change.action;
      }
      return true;
    });
  }
  return applied;
}
