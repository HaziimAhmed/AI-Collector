// Tools and MCP descriptors.
//
// A TOOL has a name, an input schema, a permission class and an executor.
//   read     runs freely (local, read-only)
//   write    BLOCKED by default: needs an approval token
//   spend    BLOCKED by default: needs an approval token, and only a mock executor may be registered
//   publish  BLOCKED by default: needs an approval token, and only a mock executor may be registered
// callTool() is a pipeline: validate -> permission -> approval -> executor.
// Every call is audited, with input NAMES only (never the values).
//
// No advertising tool (Meta Ads or any other ad platform) can be registered.
// An MCP server is only a DESCRIPTOR here. connect() refuses: no process is
// started, no server is contacted, and the status is BLOCKED with the reason.

import { createHash, randomUUID } from 'node:crypto';
import { describeDepartment, DEPARTMENTS } from '../orchestration/departments.mjs';
import { ToolRefused, HubError, safeMessage } from './errors.mjs';
import { redact } from '../intel/safe.mjs';

export const PERMISSION_CLASSES = Object.freeze(['read', 'write', 'spend', 'publish']);
export const MAX_RESULT_CHARS = 20_000;
const NAME = /^[a-z][a-z0-9._-]{0,39}$/;
const AD_WORDS = new Set(['ad', 'ads', 'adset', 'adsets', 'meta', 'facebook', 'boost', 'campaign', 'campaigns', 'budget', 'adwords', 'pixel']);
const AD_TEXT = /\b(meta ads|ads manager|ad account|ad campaign|ad set|google ads|facebook ads|instagram ads|tiktok ads|linkedin ads|boost (a )?post)\b/i;

// Returns a plain-English reason when a name or description looks like an ad tool, else null.
export function adToolRefusal(name, description = '') {
  const words = String(name).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const hit = words.find((w) => AD_WORDS.has(w));
  if (hit) return `The name contains "${hit}": advertising tools can never be registered as callable (CLAUDE.md section 8).`;
  if (AD_TEXT.test(String(description))) return 'The description mentions an advertising platform: advertising tools can never be registered as callable (CLAUDE.md section 8).';
  return null;
}

// ---- a small input-schema checker ----
// Supports: type (string number integer boolean array object), enum, minLength, maxLength,
// pattern (short), minimum, maximum, items, maxItems, properties, required, additionalProperties (default false).
export function validateInput(schema, value, at = 'input', depth = 0) {
  const errors = [];
  if (depth > 6) return [`${at}: too deeply nested`];
  if (schema === null || typeof schema !== 'object') return [`${at}: the schema is not an object`];
  const type = schema.type;
  const kind = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  const okType = type === undefined
    || (type === 'integer' ? Number.isInteger(value) : type === 'number' ? (kind === 'number' && Number.isFinite(value)) : kind === type);
  if (!okType) return [`${at}: should be ${type}, got ${kind}`];
  if (schema.enum !== undefined && !schema.enum.includes(value)) errors.push(`${at}: must be one of ${schema.enum.map(String).join(', ')}`);
  if (kind === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${at}: shorter than ${schema.minLength}`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(`${at}: longer than ${schema.maxLength}`);
    if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value)) errors.push(`${at}: does not match the required pattern`);
  }
  if (kind === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${at}: below ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${at}: above ${schema.maximum}`);
  }
  if (kind === 'array') {
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${at}: more than ${schema.maxItems} items`);
    if (schema.items) value.forEach((v, i) => errors.push(...validateInput(schema.items, v, `${at}[${i}]`, depth + 1)));
  }
  if (kind === 'object') {
    const props = schema.properties ?? {};
    for (const key of schema.required ?? []) if (!Object.hasOwn(value, key)) errors.push(`${at}.${key}: is required`);
    for (const key of Object.keys(value)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') { errors.push(`${at}.${key}: not allowed`); continue; }
      if (Object.hasOwn(props, key)) errors.push(...validateInput(props[key], value[key], `${at}.${key}`, depth + 1));
      else if (schema.additionalProperties !== true) errors.push(`${at}.${key}: is not an allowed field`);
    }
  }
  return errors;
}

// ---- approval tokens ----
// A token is issued only after the owner says yes (the app does that). It is bound
// to ONE tool and the exact input, works once, and expires.
export function createApprovals({ now = () => new Date(), ttlMs = 10 * 60_000 } = {}) {
  const tokens = new Map();
  const hash = (tool, input) => createHash('sha256').update(`${tool}\n${JSON.stringify(input ?? {})}`).digest('hex');
  return Object.freeze({
    issue({ tool, input, owner }) {
      if (typeof tool !== 'string' || typeof owner !== 'string' || !owner.trim()) throw new HubError('An approval needs a tool and the owner who approved it.', 'BAD_APPROVAL');
      const token = `approval-${randomUUID()}`;
      tokens.set(token, { tool, inputHash: hash(tool, input), expiresAt: now().getTime() + ttlMs, used: false });
      return token;
    },
    // Returns null when the token is good (and spends it), otherwise a reason.
    consume(token, tool, input) {
      const t = typeof token === 'string' ? tokens.get(token) : undefined;
      if (!t) return 'The approval token is not known.';
      if (t.used) return 'The approval token was already used.';
      if (now().getTime() > t.expiresAt) return 'The approval token has expired.';
      if (t.tool !== tool) return 'The approval token is for a different tool.';
      if (t.inputHash !== hash(tool, input)) return 'The approval token is for different input.';
      t.used = true;
      return null;
    },
  });
}

// ---- the tool registry ----
export function createToolRegistry({ audit = () => {}, approvals = createApprovals(), timeoutMs = 5000 } = {}) {
  const tools = new Map();

  function register(def) {
    if (def === null || typeof def !== 'object') throw new ToolRefused('A tool definition must be an object.');
    const { name, description = '', permission, inputSchema, execute, mock = false, builtin = false } = def;
    if (typeof name !== 'string' || !NAME.test(name)) throw new ToolRefused('The tool name must be 1-40 lowercase letters, digits, dots, dashes or underscores, starting with a letter.');
    if (tools.has(name)) throw new ToolRefused(`A tool called "${name}" already exists.`);
    const ad = adToolRefusal(name, description);
    if (ad) throw new ToolRefused(`Refused "${name}". ${ad}`);
    if (!PERMISSION_CLASSES.includes(permission)) throw new ToolRefused(`permission must be one of: ${PERMISSION_CLASSES.join(', ')}.`);
    if (inputSchema === null || typeof inputSchema !== 'object' || inputSchema.type !== 'object') throw new ToolRefused('inputSchema must be an object schema (type: "object").');
    if (typeof execute !== 'function') throw new ToolRefused('A tool needs an execute function.');
    if ((permission === 'spend' || permission === 'publish') && mock !== true) throw new ToolRefused(`A ${permission} tool can only be registered with a mock executor in this build (Stage 1).`);
    tools.set(name, Object.freeze({ name, description: String(description).slice(0, 200), permission, inputSchema, execute, mock: mock === true, builtin: builtin === true }));
    return name;
  }

  const emit = (event) => { try { audit({ ...event }); return true; } catch { return false; } };

  async function callTool({ tool, input = {}, approval } = {}) {
    const done = (stage, ok, extra) => {
      const permission = tools.get(tool)?.permission ?? null;
      const audited = emit({ type: 'tool.call', tool: String(tool).slice(0, 40), permission, stage, ok, reason: ok ? null : extra.error });
      return { ok, stage, tool, ...(audited ? {} : { auditFailed: true }), ...extra };
    };
    const t = typeof tool === 'string' && tools.has(tool) ? tools.get(tool) : undefined;
    if (!t) return done('lookup', false, { error: 'Unknown tool.' });

    const problems = validateInput(t.inputSchema, input);
    if (problems.length) return done('validate', false, { error: `The input was refused: ${problems.slice(0, 5).join('; ')}.` });

    if (t.permission !== 'read' && approval === undefined) {
      return done('permission', false, { status: 'BLOCKED', error: `${t.permission} tools are blocked by default and need an owner approval token.` });
    }
    if (t.permission !== 'read') {
      const why = approvals.consume(approval, t.name, input);
      if (why) return done('approval', false, { status: 'BLOCKED', error: why });
    }

    // Written down BEFORE anything runs. If the log cannot be written, nothing runs.
    if (!emit({ type: 'tool.attempt', tool: t.name, permission: t.permission, inputNames: Object.keys(input) })) {
      return { ok: false, stage: 'audit', tool, error: 'The audit log could not be written, so the tool was not run.', auditFailed: true };
    }
    let timer;
    try {
      const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('The tool took too long.')), timeoutMs); });
      const result = await Promise.race([Promise.resolve().then(() => t.execute(structuredClone(input))), late]);
      const json = JSON.stringify(result ?? null);
      if (json === undefined || json.length > MAX_RESULT_CHARS) return done('execute', false, { error: `The result was missing or larger than ${MAX_RESULT_CHARS} letters.` });
      return done('execute', true, { result: JSON.parse(redact(json)), mock: t.mock });
    } catch (error) {
      return done('execute', false, { error: safeMessage(error) });
    } finally {
      clearTimeout(timer);
    }
  }

  return Object.freeze({
    register, callTool, approvals,
    has: (name) => tools.has(name),
    list: () => [...tools.values()].map((t) => ({
      name: t.name, description: t.description, permission: t.permission, builtin: t.builtin, mock: t.mock,
      inputFields: Object.keys(t.inputSchema.properties ?? {}),
      // Read tools run locally (PARTIAL: local only). Others stay blocked unless approved; mock executors are MOCK.
      status: t.permission !== 'read' ? 'BLOCKED' : t.mock ? 'MOCK' : 'PARTIAL',
      reason: t.permission !== 'read' ? `${t.permission} calls need an owner approval token.` : 'Runs locally and only reads.',
    })),
  });
}

// ---- local read-only built-ins ----
export function registerBuiltins(registry, { now = () => new Date() } = {}) {
  registry.register({
    name: 'text-stats', description: 'Counts the letters, words and lines of a text.', permission: 'read', builtin: true,
    inputSchema: { type: 'object', required: ['text'], properties: { text: { type: 'string', maxLength: 20000 } } },
    execute: ({ text }) => ({ characters: text.length, words: text.trim() ? text.trim().split(/\s+/).length : 0, lines: text.split('\n').length }),
  });
  registry.register({
    name: 'clock', description: 'Tells the current time (from the hub clock).', permission: 'read', builtin: true,
    inputSchema: { type: 'object', properties: {} },
    execute: () => ({ nowIso: now().toISOString() }),
  });
  registry.register({
    name: 'department-lookup', description: 'Lists the agent profiles of one department and which can run.', permission: 'read', builtin: true,
    inputSchema: { type: 'object', required: ['department'], properties: { department: { type: 'string', enum: Object.keys(DEPARTMENTS) } } },
    execute: ({ department }) => {
      const d = describeDepartment(department);
      return { department: d.id, name: d.name, status: d.status, counts: d.counts, profiles: d.profiles.map((p) => ({ id: p.id, name: p.name, status: p.status })) };
    },
  });
}

// ---- MCP server descriptors ----
export function createMcpRegistry({ audit = () => {} } = {}) {
  const servers = new Map();
  const REASON = 'MCP connections are blocked in this build: no server is started or contacted, and no process is spawned.';

  function register(def) {
    if (def === null || typeof def !== 'object') throw new ToolRefused('An MCP descriptor must be an object.');
    const { name, transport, tools: declared = [], command, url } = def;
    if (typeof name !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(name)) throw new ToolRefused('The server name must be 1-40 lowercase letters, digits or dashes.');
    if (servers.has(name)) throw new ToolRefused(`An MCP server called "${name}" already exists.`);
    if (!['stdio', 'http'].includes(transport)) throw new ToolRefused('transport must be stdio or http.');
    if (transport === 'stdio' && (typeof command !== 'string' || !command.trim() || command.length > 200)) throw new ToolRefused('A stdio server needs a command text (it is stored, never run).');
    if (transport === 'http') {
      let u; try { u = new URL(url); } catch { throw new ToolRefused('An http server needs a valid url (it is stored, never contacted).'); }
      if (!['http:', 'https:'].includes(u.protocol)) throw new ToolRefused('The url must be http or https.');
    }
    if (!Array.isArray(declared) || declared.length > 50 || !declared.every((t) => typeof t === 'string' && NAME.test(t))) throw new ToolRefused('tools must be a list of up to 50 tool names.');
    // The command and the url are kept out of the public view: they could hold secrets.
    servers.set(name, Object.freeze({
      name, transport,
      declaredTools: Object.freeze(declared.map((t) => Object.freeze({ name: t, callable: false, reason: adToolRefusal(t) ?? 'Declared by the server; not callable because connect() is blocked.' }))),
    }));
    return name;
  }

  function connect(name) {
    const s = servers.get(name);
    if (!s) throw new ToolRefused('Unknown MCP server.');
    audit({ type: 'mcp.connect-refused', server: name });
    return { server: name, connected: false, status: 'BLOCKED', reason: REASON };
  }

  return Object.freeze({
    register, connect,
    list: () => [...servers.values()].map((s) => ({ name: s.name, transport: s.transport, status: 'BLOCKED', reason: REASON, declaredTools: s.declaredTools.map((t) => ({ ...t })) })),
  });
}
