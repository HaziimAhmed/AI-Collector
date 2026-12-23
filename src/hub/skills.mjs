// Skills: small prompt templates stored as `skills/<id>/SKILL.md`.
//   - Discovery scans a skills folder (default <engine>/skills) and also accepts
//     an extra list given as data (the app keeps its own list).
//   - The front matter is read by a strict, tiny parser (no yaml library).
//   - A skill file is only DATA. Its text is never run, imported or evaluated.
//   - Running a skill = fill its template (safe, escaped substitution), check its
//     permissions, then hand the prompt to the hub's router and connector
//     (the mock provider below Stage 2). An audit callback hears about each run.
//
// File format:
//   ---
//   name: Short name
//   description: One sentence.
//   inputs: [brief, tone]        (names used as {{brief}} in the text below)
//   permissions: [read]
//   task: summarize               (optional: draft | summarize | classify | reason | bulk-extract)
//   ---
//   Prompt text with {{brief}} in it.

import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SkillError, safeMessage } from './errors.mjs';
import { TASK_CLASSES } from './router.mjs';

export const DEFAULT_SKILLS_DIR = fileURLToPath(new URL('../../skills/', import.meta.url));
export const LIMITS = Object.freeze({
  fileBytes: 16 * 1024, templateChars: 6000, nameChars: 60, descriptionChars: 300,
  maxInputs: 12, inputChars: 2000, promptChars: 4000, maxSkills: 100,
});
const ID = /^[a-z0-9-]{1,40}$/;
const INPUT = /^[a-z][a-z0-9_]{0,29}$/;
const PERMISSIONS = Object.freeze(['read', 'web', 'spend', 'publish', 'external']);
const RUNNABLE_PERMISSIONS = Object.freeze(['read']); // everything else is locked in this build
const KEYS = new Set(['name', 'description', 'inputs', 'permissions', 'task']);
const PLACEHOLDER = /\{\{\s*([a-z][a-z0-9_]{0,29})\s*\}\}/g;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

function parseList(text, what) {
  const m = /^\[(.*)\]$/.exec(text.trim());
  if (!m) throw new SkillError(`${what} must be a list like [a, b].`);
  const items = m[1].trim() === '' ? [] : m[1].split(',').map((s) => s.trim());
  if (items.some((s) => s === '')) throw new SkillError(`${what} has an empty item.`);
  return items;
}

// Reads one SKILL.md text. Returns { meta, body } or throws SkillError.
export function parseSkillFile(raw) {
  if (typeof raw !== 'string') throw new SkillError('The skill file is not text.');
  if (CONTROL.test(raw)) throw new SkillError('The skill file contains control characters.');
  const text = raw.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  const lines = text.split('\n');
  if (lines[0] !== '---') throw new SkillError('The file must start with a line of three dashes (---).');
  const end = lines.indexOf('---', 1);
  if (end === -1) throw new SkillError('The front matter is never closed with a second --- line.');
  const meta = {};
  for (const line of lines.slice(1, end)) {
    if (line.trim() === '') continue;
    const m = /^([a-z]+):[ \t]*(.*)$/.exec(line);
    if (!m) throw new SkillError(`Front matter line not understood: "${line.slice(0, 40)}".`);
    const [, key, value] = m;
    if (!KEYS.has(key)) throw new SkillError(`Unknown front matter key "${key}".`);
    if (Object.hasOwn(meta, key)) throw new SkillError(`The key "${key}" appears twice.`);
    meta[key] = key === 'inputs' || key === 'permissions' ? parseList(value, key) : value.trim();
  }
  return { meta, body: lines.slice(end + 1).join('\n').trim() };
}

// Checks parsed data. Returns { problems, entry } where entry is the skill (even when it has problems).
function build({ id, meta, body, source }) {
  const problems = [];
  if (typeof id !== 'string' || !ID.test(id)) problems.push('The id must be 1-40 lowercase letters, digits or dashes.');
  const name = String(meta.name ?? '');
  const description = String(meta.description ?? '');
  const inputs = meta.inputs ?? [];
  const permissions = meta.permissions ?? ['read'];
  const task = meta.task ?? 'draft';
  if (!name || name.length > LIMITS.nameChars) problems.push(`name is needed (up to ${LIMITS.nameChars} letters).`);
  if (!description || description.length > LIMITS.descriptionChars) problems.push(`description is needed (up to ${LIMITS.descriptionChars} letters).`);
  if (!Array.isArray(inputs) || inputs.length > LIMITS.maxInputs || !inputs.every((i) => typeof i === 'string' && INPUT.test(i)) || new Set(inputs).size !== inputs.length) {
    problems.push(`inputs must be up to ${LIMITS.maxInputs} different names of lowercase letters, digits and underscores.`);
  }
  if (!Array.isArray(permissions) || !permissions.every((p) => PERMISSIONS.includes(p))) problems.push(`permissions must come from: ${PERMISSIONS.join(', ')}.`);
  if (!TASK_CLASSES.includes(task)) problems.push(`task must be one of: ${TASK_CLASSES.join(', ')}.`);
  if (typeof body !== 'string' || !body) problems.push('The prompt text is empty.');
  else if (body.length > LIMITS.templateChars) problems.push(`The prompt text is longer than ${LIMITS.templateChars} letters.`);
  else {
    const used = new Set([...body.matchAll(PLACEHOLDER)].map((m) => m[1]));
    for (const u of used) if (!inputs.includes(u)) problems.push(`The text uses {{${u}}}, which is not a declared input.`);
    if (/\{\{|\}\}/.test(body.replace(PLACEHOLDER, ''))) problems.push('The text has a broken {{placeholder}}.');
  }
  const wide = Array.isArray(permissions) ? permissions.filter((p) => !RUNNABLE_PERMISSIONS.includes(p)) : [];
  let status = 'ready';
  let reason = null;
  if (problems.length) { status = 'invalid'; reason = problems[0]; } else if (wide.length) { status = 'blocked'; reason = `It asks for ${wide.join(', ')}, which is locked in this build.`; }
  return Object.freeze({
    id: String(id), name, description, inputs: Object.freeze([...(Array.isArray(inputs) ? inputs : [])]),
    permissions: Object.freeze([...(Array.isArray(permissions) ? permissions : [])]), task, source, status, reason,
    problems: Object.freeze(problems), template: problems.length ? '' : body,
  });
}

// Reads one folder, with every safety check. Never follows links, never leaves `root`.
function readSkillDir(root, id) {
  const dir = path.join(root, id);
  const file = path.join(dir, 'SKILL.md');
  const bad = (why) => Object.freeze({ id, name: '', description: '', inputs: Object.freeze([]), permissions: Object.freeze([]), task: 'draft', source: 'directory', status: 'invalid', reason: why, problems: Object.freeze([why]), template: '' });
  let st;
  try { st = lstatSync(file); } catch { return bad('There is no SKILL.md file in this folder.'); }
  if (st.isSymbolicLink() || !st.isFile()) return bad('SKILL.md must be a normal file, not a link.');
  if (st.size > LIMITS.fileBytes) return bad(`SKILL.md is larger than ${LIMITS.fileBytes} bytes.`);
  const real = realpathSync(file);
  if (!real.startsWith(realpathSync(root) + path.sep)) return bad('SKILL.md is outside the skills folder.');
  try {
    const { meta, body } = parseSkillFile(readFileSync(file, 'utf8'));
    return build({ id, meta, body, source: 'directory' });
  } catch (error) { return bad(safeMessage(error)); }
}

// Finds all skills: the folder first (sorted), then the extra list. A repeated id is rejected.
export function discoverSkills({ dir = DEFAULT_SKILLS_DIR, extra = [] } = {}) {
  const found = [];
  if (dir !== null) {
    let names = [];
    try {
      const root = realpathSync(dir);
      names = readdirSync(root, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.isSymbolicLink() && ID.test(d.name)).map((d) => d.name).sort();
      if (names.length > LIMITS.maxSkills) names = names.slice(0, LIMITS.maxSkills);
      for (const id of names) found.push(readSkillDir(root, id));
    } catch { /* a missing folder simply has no skills */ }
  }
  if (!Array.isArray(extra)) throw new SkillError('The extra skills must be a list.');
  for (const item of extra.slice(0, LIMITS.maxSkills)) {
    if (item === null || typeof item !== 'object') { found.push(build({ id: '?', meta: {}, body: '', source: 'extra' })); continue; }
    const meta = {
      name: item.name, description: item.description, inputs: item.inputs, permissions: item.permissions ?? ['read'], task: item.task,
    };
    for (const k of Object.keys(meta)) if (meta[k] === undefined) delete meta[k];
    found.push(build({ id: item.id, meta, body: typeof item.template === 'string' ? item.template.trim() : '', source: 'extra' }));
  }
  const seen = new Set();
  return found.map((s) => {
    if (seen.has(s.id)) return Object.freeze({ ...s, status: 'invalid', reason: 'Another skill already uses this id.', problems: Object.freeze([...s.problems, 'Another skill already uses this id.']), template: '' });
    seen.add(s.id);
    return s;
  });
}

// Safe substitution: one pass, values cannot add new placeholders, control
// characters are removed and braces are broken apart.
export function fillTemplate(template, inputs) {
  return template.replace(PLACEHOLDER, (_, name) => String(inputs[name])
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\{\{/g, '{ {').replace(/\}\}/g, '} }'));
}

export function createSkills({ dir = DEFAULT_SKILLS_DIR, extra = [], complete, audit = () => {} } = {}) {
  if (typeof complete !== 'function') throw new SkillError('Skills need a complete() function to run.');
  let list = discoverSkills({ dir, extra });
  const find = (id) => list.find((s) => s.id === id);

  // Public view: never includes the template text.
  const describe = (s) => ({
    id: s.id, name: s.name, description: s.description, inputs: [...s.inputs], permissions: [...s.permissions], task: s.task,
    source: s.source, runnable: s.status === 'ready', status: s.status === 'ready' ? 'MOCK' : 'BLOCKED', reason: s.reason,
  });

  function checkPermission(skill, granted = { read: true }) {
    const missing = skill.permissions.filter((p) => granted[p] !== true);
    return { ok: missing.length === 0, missing };
  }

  async function run(id, inputs = {}, { granted } = {}) {
    const skill = find(id);
    if (!skill) throw new SkillError(`Unknown skill "${String(id).slice(0, 40)}".`);
    if (skill.status !== 'ready') throw new SkillError(`The skill ${skill.id} cannot run: ${skill.reason}`);
    const perm = checkPermission(skill, granted);
    if (!perm.ok) {
      audit({ type: 'skill.denied', skill: id, missing: perm.missing });
      throw new SkillError(`The skill ${skill.id} needs permission for ${perm.missing.join(', ')}, which is not granted.`);
    }
    if (inputs === null || typeof inputs !== 'object' || Array.isArray(inputs)) throw new SkillError('The inputs must be an object.');
    const given = Object.keys(inputs);
    const extraNames = given.filter((k) => !skill.inputs.includes(k));
    if (extraNames.length) throw new SkillError(`Unknown input: ${extraNames.map((k) => k.slice(0, 30)).join(', ')}.`);
    for (const name of skill.inputs) {
      const v = inputs[name];
      if (!(typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v)))) throw new SkillError(`The input "${name}" must be text or a number.`);
      if (String(v).length > LIMITS.inputChars) throw new SkillError(`The input "${name}" is longer than ${LIMITS.inputChars} letters.`);
    }
    const prompt = fillTemplate(skill.template, inputs);
    if (prompt.length > LIMITS.promptChars) throw new SkillError(`The finished prompt is longer than ${LIMITS.promptChars} letters.`);
    audit({ type: 'skill.run', skill: id, inputNames: [...skill.inputs], promptLetters: prompt.length });
    try {
      const answer = await complete({ taskClass: skill.task, prompt });
      audit({ type: 'skill.done', skill: id, simulated: answer.simulated === true });
      return { skill: id, ...answer };
    } catch (error) {
      audit({ type: 'skill.failed', skill: id, reason: safeMessage(error) });
      throw error;
    }
  }

  return Object.freeze({
    list: () => list.map(describe),
    get: (id) => { const s = find(id); return s ? describe(s) : null; },
    rescan: () => { list = discoverSkills({ dir, extra }); return list.length; },
    checkPermission: (id, granted) => { const s = find(id); if (!s) throw new SkillError('Unknown skill.'); return checkPermission(s, granted); },
    run,
  });
}
