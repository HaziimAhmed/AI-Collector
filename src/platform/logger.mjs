// A small logger: one JSON object per line, written to a file in the data folder. It rotates
// when the file gets big, hides secrets, emails and phone numbers, and NEVER throws.

import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { redact } from '../intel/safe.mjs';

const LEVELS = ['debug', 'info', 'warn', 'error'];
const SECRET_KEY = /(?:api[-_]?key|secret|token|password|passwd|credential|authorization|cookie|private[-_]?key)/i;
// key=value or key: value pairs that hold a secret, and long unbroken token-like strings.
const PAIR = /\b(api[-_]?key|secret|token|password|passwd|authorization)(\s*[=:]\s*)("[^"]*"|'[^']*'|\S+)/gi;
const LONG_TOKEN = /\b[A-Za-z0-9_-]{32,}\b/g;

export function cleanText(text) {
  return redact(String(text)).replace(PAIR, '$1$2[secret]').replace(LONG_TOKEN, '[secret]');
}

export function cleanValue(value, depth = 0) {
  if (depth > 6) return '[too deep]';
  if (typeof value === 'string') return cleanText(value);
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => cleanValue(v, depth + 1));
  if (value instanceof Error) return { name: value.name, message: cleanText(value.message) }; // no stack: it holds paths
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).slice(0, 50).map(([k, v]) => [k, SECRET_KEY.test(k) ? '[secret]' : cleanValue(v, depth + 1)]));
  }
  return value;
}

export function createLogger({ dir, fileName = 'platform.log', maxBytes = 1_000_000, maxFiles = 3, now = () => new Date().toISOString(), minLevel = 'info' } = {}) {
  const file = dir ? path.join(dir, fileName) : null;
  const floor = Math.max(0, LEVELS.indexOf(minLevel));

  function rotate() {
    // platform.log -> platform.log.1 -> platform.log.2 ... the oldest one is removed.
    rmSync(`${file}.${maxFiles - 1}`, { force: true });
    for (let n = maxFiles - 2; n >= 1; n -= 1) if (existsSync(`${file}.${n}`)) renameSync(`${file}.${n}`, `${file}.${n + 1}`);
    if (maxFiles > 1) renameSync(file, `${file}.1`); else rmSync(file, { force: true });
  }

  function log(level, event, data = {}) {
    try {
      if (!file || !LEVELS.includes(level) || LEVELS.indexOf(level) < floor) return false;
      const line = `${JSON.stringify({ at: now(), level, event: cleanText(event), data: cleanValue(data) })}\n`;
      mkdirSync(dir, { recursive: true });
      if (existsSync(file) && statSync(file).size + Buffer.byteLength(line) > maxBytes) rotate();
      appendFileSync(file, line);
      return true;
    } catch {
      return false; // logging must never break the app
    }
  }

  return { file, log, debug: (e, d) => log('debug', e, d), info: (e, d) => log('info', e, d), warn: (e, d) => log('warn', e, d), error: (e, d) => log('error', e, d) };
}
