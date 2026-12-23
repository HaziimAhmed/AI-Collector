// The AI Hub: one object that ties providers, keys, routing, health, agents,
// delegation, skills and tools together. Everything is offline in this delivery:
// live calls are locked, so every route ends at the mock provider.
//
//   const hub = createHub({ transport, keys, now, audit });
//   hub.status()   -> JSON-safe view; every item has ONE status word:
//                     LIVE | AUTHENTICATION REQUIRED | PARTIAL | MOCK | BLOCKED
//                     (nothing can be LIVE here)

import { POLICY } from '../../engine/policy.mjs';
import { createConnector } from '../connector/connector.mjs';
import { createMockProvider } from '../connector/mock-provider.mjs';
import { createConnectorRunner } from '../connector/runner.mjs';
import { createSpendingBook } from '../connector/spending.mjs';
import { HubError, LiveLocked, STATUS_WORDS, safeMessage } from './errors.mjs';
import { createDeniedTransport, assertTransport } from './transport.mjs';
import { createKeyring, isKeyStore } from './keys.mjs';
import { CATALOGUE_PROVIDERS, LIVE_PROVIDER_IDS, PRICING, createProvider, liveCallsAllowed, liveCallsWhyNot, DELIVERY_LOCK } from './providers.mjs';
import { createHealth } from './health.mjs';
import { createRouter, MOCK_MODEL } from './router.mjs';
import { createAgentRegistry } from './agents.mjs';
import { createOrchestration, ROLE_TASK_CLASS } from './orchestration.mjs';
import { createSkills } from './skills.mjs';
import { createToolRegistry, createMcpRegistry, registerBuiltins } from './tools.mjs';

const AUDIT_KEEP = 500;
const simulatedOnly = async (shown) => shown.simulated === true; // approves only the mock

export function createHub({
  transport = createDeniedTransport(), keys, now = () => new Date(), audit,
  skillsDir, extraSkills = [], mock = {}, caps, ledger, failureThreshold, coolDownMs,
} = {}) {
  assertTransport(transport);
  if (keys !== undefined && !isKeyStore(keys)) throw new HubError('keys must have has, get, set and remove.', 'BAD_KEYS');
  if (audit !== undefined && typeof audit !== 'function') throw new HubError('audit must be a function.', 'BAD_CONFIG');

  // ---- audit: kept in memory (newest last) and passed on to the caller's function ----
  const log = [];
  const emit = (event) => {
    const entry = { at: now().toISOString(), ...event };
    log.push(entry);
    if (log.length > AUDIT_KEEP) log.shift();
    if (audit) audit({ ...entry });
  };

  // ---- one shared spending ledger, so the router and every connector see the same book ----
  const days = new Map();
  const sharedLedger = ledger ?? { load: (day) => days.get(day), save: (day, usd) => { days.set(day, usd); } };
  const book = createSpendingBook({ caps, now, ledger: sharedLedger });

  const keyring = createKeyring(keys);
  // What the live gate looks at. The owner's authorization has no way to be given in this delivery.
  const gate = (id) => ({ stage: POLICY.approvedStage, keyPresent: keyring.has(id), ownerAuthorization: false });

  const live = Object.fromEntries(LIVE_PROVIDER_IDS.map((id) => [id, createProvider(id, { transport, keys: keyring, gate })]));
  const providers = { mock: { id: 'mock', kind: 'mock' }, ...live };
  const kinds = Object.fromEntries(Object.entries(providers).map(([id, p]) => [id, p.kind]));
  const health = createHealth({ now, gate, transport, keys: keyring, kinds, failureThreshold, coolDownMs });
  const router = createRouter({ providers, health, gate, book });
  const lastCheck = new Map();

  // ---- running a model call (mock only) ----
  function connectorFor(route) {
    if (!route.simulated) throw new LiveLocked(route.provider, liveCallsWhyNot(gate(route.provider))); // belt and braces
    const adapter = createMockProvider({ model: route.model, ...mock });
    return createConnector({ adapter, approve: simulatedOnly, caps, now, ledger: sharedLedger });
  }

  async function complete({ taskClass, prompt, tokens }) {
    const route = router.route(taskClass, { tokens });
    const connector = connectorFor(route);
    try {
      const answer = await connector.request(prompt);
      health.recordSuccess(route.provider);
      return { ...answer, route: { provider: route.provider, tier: route.tier, taskClass, explanation: route.explanation } };
    } catch (error) {
      health.recordFailure(route.provider, error);
      throw error;
    }
  }

  async function runRole(role, payload) {
    const taskClass = Object.hasOwn(ROLE_TASK_CLASS, role) ? ROLE_TASK_CLASS[role] : 'draft';
    const route = router.route(taskClass);
    const run = createConnectorRunner(connectorFor(route));
    try {
      const out = await run(role, payload);
      health.recordSuccess(route.provider);
      return out;
    } catch (error) {
      health.recordFailure(route.provider, error);
      throw error;
    }
  }

  // ---- agents, delegation, skills, tools ----
  const agents = createAgentRegistry({ now, emit });
  const orchestration = createOrchestration({ agents, runRole, emit });
  const skills = createSkills({ dir: skillsDir, extra: extraSkills, complete, audit: emit });
  const tools = createToolRegistry({ audit: emit });
  registerBuiltins(tools, { now });
  const mcp = createMcpRegistry({ audit: emit });

  // ---- status ----
  function providerStatus() {
    const list = [{
      id: 'mock', name: 'Mock provider', kind: 'mock', status: 'MOCK', implemented: true,
      reason: 'Built in. It answers from a fixed rule, makes no network call and spends nothing.', keyHeld: false,
      health: health.state('mock').state,
    }];
    for (const id of LIVE_PROVIDER_IDS) {
      const ctx = gate(id);
      const allowed = liveCallsAllowed(ctx);
      list.push({
        id, name: live[id].name, kind: 'live', implemented: true, endpoint: live[id].endpoint,
        status: allowed ? (lastCheck.get(id)?.status ?? 'PARTIAL') : 'BLOCKED',
        reason: allowed ? 'Live calls are allowed.' : liveCallsWhyNot(ctx).join(' '),
        keyHeld: ctx.keyPresent, // true or false only, never the key
        tiers: Object.fromEntries(Object.entries(live[id].tiers).map(([t, v]) => [t, { model: v.model, inputPerMillionUsd: v.inputPerM, outputPerMillionUsd: v.outputPerM }])),
        pricing: { checked: PRICING.checked, pricesVerified: PRICING.pricesVerified },
        health: health.state(id).state,
      });
    }
    for (const c of CATALOGUE_PROVIDERS) list.push({ id: c.id, name: c.name, kind: 'live', implemented: false, status: c.status, reason: c.reason, keyHeld: false, health: 'unknown' });
    return list;
  }

  const agentWord = (s) => (s.state === 'idle' || s.state === 'working' ? 'MOCK' : 'BLOCKED');

  function status() {
    const section = {
      stage: {
        approvedStage: POLICY.approvedStage, liveCalls: false, deliveryLock: DELIVERY_LOCK,
        note: 'Live AI calls are locked. Everything runs on the mock provider.',
      },
      providers: providerStatus(),
      routing: router.table(),
      agents: agents.list().map((a) => ({
        id: a.id, name: a.name, department: a.department, role: a.role, lead: a.lead, skills: a.skills,
        permissions: { ...a.permissions }, state: a.status.state, status: agentWord(a.status), reason: a.status.reason, lastResult: a.status.lastResult,
      })),
      skills: skills.list(),
      tools: tools.list(),
      mcp: mcp.list(),
    };
    const words = [...section.providers, ...section.routing, ...section.agents, ...section.skills, ...section.tools, ...section.mcp].map((x) => x.status);
    const summary = Object.fromEntries(STATUS_WORDS.map((w) => [w, words.filter((x) => x === w).length]));
    return { generatedAt: now().toISOString(), ...section, summary };
  }

  return Object.freeze({
    status,
    complete, route: router.route, explain: router.explain,
    async checkProvider(id) {
      if (!Object.hasOwn(providers, id)) throw new HubError(`Unknown provider "${String(id).slice(0, 30)}".`, 'UNKNOWN_PROVIDER');
      const result = await health.check(id);
      lastCheck.set(id, result);
      return result;
    },
    health,
    registerAgent: (def) => agents.register(def),
    agents,
    routeTask: orchestration.routeTask, delegate: orchestration.delegate, checkSplit: orchestration.checkSplit,
    skills,
    runSkill: (id, inputs, options) => skills.run(id, inputs, options),
    registerTool: (def) => tools.register(def),
    callTool: (call) => tools.callTool(call),
    issueApproval: (grant) => tools.approvals.issue(grant),
    registerMcp: (def) => mcp.register(def),
    connectMcp: (name) => mcp.connect(name),
    setKey: (id, key) => keyring.set(id, key),
    removeKey: (id) => keyring.remove(id),
    hasKey: (id) => keyring.has(id),
    auditLog: () => log.map((e) => ({ ...e })),
    safeMessage,
    MOCK_MODEL,
  });
}
