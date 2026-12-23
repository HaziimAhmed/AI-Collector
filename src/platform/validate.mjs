// Small input checks shared by the platform modules. Plain text only, no personal data.

import { redact } from '../intel/safe.mjs';
import { invalid } from './errors.mjs';

export function plainText(value, label, { min = 1, max = 200 } = {}) {
  if (typeof value !== 'string') throw invalid(`${label} must be text.`);
  const text = value.trim();
  if (text.length < min || text.length > max) throw invalid(`${label} must be ${min === 0 ? 'up to' : `${min} to`} ${max} characters.`);
  if (redact(text) !== text) throw invalid(`${label} must be plain text with no personal data or secrets.`);
  return text;
}

export function oneOf(value, list, label) {
  if (!list.includes(value)) throw invalid(`${label} must be one of: ${list.join(', ')}.`);
  return value;
}

export function id(value, label) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 80) throw invalid(`${label} is missing or not valid.`);
  return value;
}

// A real calendar day written like 2026-12-31.
export function day(value, label) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw invalid(`${label} must look like 2026-12-31.`);
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw invalid(`${label} is not a real date.`);
  return value;
}

// Channel names and service ids: short lower-case words.
export function slug(value, label, max = 40) {
  if (typeof value !== 'string') throw invalid(`${label} must be text.`);
  const text = value.trim().toLowerCase();
  if (!new RegExp(`^[a-z0-9][a-z0-9._-]{0,${max - 1}}$`).test(text)) throw invalid(`${label} must be short lower-case letters, numbers, dots, dashes or underscores.`);
  return text;
}

// Free JSON data (a brief, an agent setting). Must be plain JSON with no personal data.
const SECRET_KEY = /(?:api[-_]?key|secret|token|password|passwd|credential|authorization|private[-_]?key)/i;
export function plainJson(value, label, { maxChars = 20000 } = {}) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw invalid(`${label} must be an object.`);
  const walk = (node, depth) => {
    if (depth > 8) throw invalid(`${label} is nested too deeply.`);
    if (node && typeof node === 'object') {
      for (const [key, inner] of Object.entries(node)) {
        if (SECRET_KEY.test(key)) throw invalid(`${label} must not hold keys, tokens or passwords.`);
        walk(inner, depth + 1);
      }
    } else if (typeof node === 'number' && !Number.isFinite(node)) throw invalid(`${label} holds a number that is not valid.`);
    else if (node !== null && !['string', 'number', 'boolean'].includes(typeof node)) throw invalid(`${label} holds something that is not plain data.`);
  };
  walk(value, 0);
  const json = JSON.stringify(value);
  if (json.length > maxChars) throw invalid(`${label} is too long.`);
  if (redact(json) !== json) throw invalid(`${label} holds personal data or a secret. Remove it first.`);
  return value;
}
