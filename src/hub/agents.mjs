// Hub agents, built ON TOP of the existing registry and departments.
//   - An agent is a named worker in a department. It runs an engine role
//     (src/orchestration/registry.mjs) or it is a catalogue profile that cannot run.
//   - Permissions are always the frozen LOCKED set. A later grant is only a DATA
//     record that needs an owner approval record; it changes nothing now.
//   - Status per agent: idle | working | blocked | locked | catalogue-only,
//     with a reason and the last result.
// Nothing here calls a model: running is done by orchestration.mjs.

import { ROLES, LOCKED } from '../orchestration/registry.mjs';
import { PROFILE_LIST, DEPARTMENTS, PLATFORM_ROLES, describeProfile } from '../orchestration/departments.mjs';
import { HubError } from './errors.mjs';

export const AGENT_STATES = Object.freeze(['idle', 'working', 'blocked', 'locked', 'catalogue-only']);
const ID = /^[a-z0-9-]{1,40}$/;
const SKILL_ID = /^[a-z0-9-]{1,40}$/;
const sameLocked = (p) => p !== null && typeof p === 'object' && JSON.stringify(Object.fromEntries(Object.keys(LOCKED).map((k) => [k, p[k]]))) === JSON.stringify(LOCKED)
  && Object.keys(p).length === Object.keys(LOCKED).length;

export function createAgentRegistry({ now = () => new Date(), emit = () => {}, seed = true } = {}) {
  const agents = new Map(); // id -> definition (frozen)
  const live = new Map(); // id -> { state, reason, lastResult, load }
  const grants = []; // data only: requests for wider permissions
  const iso = () => now().toISOString();

  function register(def) {
    if (def === null || typeof def !== 'object') throw new HubError('An agent definition must be an object.', 'BAD_AGENT');
    const { id, name, department, role, profile, skills = [], lead = false, needsLive = false, permissions } = def;
    if (typeof id !== 'string' || !ID.test(id)) throw new HubError('The agent id must be 1-40 letters, digits or dashes.', 'BAD_AGENT');
    if (agents.has(id)) throw new HubError(`An agent called "${id}" is already registered.`, 'BAD_AGENT');
    if (typeof name !== 'string' || !name.trim() || name.length > 80) throw new HubError('The agent needs a name of up to 80 letters.', 'BAD_AGENT');
    if (permissions !== undefined && !sameLocked(permissions)) throw new HubError('An agent cannot set its own permissions. They stay locked until the owner approves a grant.', 'BAD_AGENT');
    if (!Array.isArray(skills) || skills.length > 10 || !skills.every((s) => typeof s === 'string' && SKILL_ID.test(s))) throw new HubError('skills must be a list of up to 10 skill ids.', 'BAD_AGENT');
    if ((role === undefined) === (profile === undefined)) throw new HubError('Give exactly one of "role" (an engine role) or "profile" (a catalogue profile).', 'BAD_AGENT');

    let dept = department;
    let engineRole = null;
    let catalogueReason = null;
    let platform = false;
    if (role !== undefined) {
      if (typeof role !== 'string' || !Object.hasOwn(ROLES, role)) throw new HubError(`"${String(role).slice(0, 40)}" is not an engine role.`, 'BAD_AGENT');
      if (ROLES[role].runner === true) engineRole = role;
      else if (role !== 'code-review' && PLATFORM_ROLES.includes(role)) { platform = true; dept ??= 'platform'; } else throw new HubError(`No agent runs the role ${role}.`, 'BAD_AGENT');
    } else {
      const p = PROFILE_LIST.find((x) => x.id === profile);
      if (!p) throw new HubError(`"${String(profile).slice(0, 40)}" is not a catalogue profile.`, 'BAD_AGENT');
      dept ??= p.department;
      if (dept !== p.department) throw new HubError(`The profile ${profile} belongs to ${p.department}, not ${dept}.`, 'BAD_AGENT');
      const d = describeProfile(p.id);
      if (d.runnable) engineRole = d.role; else catalogueReason = d.reason;
    }
    if (!platform && !Object.hasOwn(DEPARTMENTS, dept)) throw new HubError(`Unknown department "${String(dept).slice(0, 40)}".`, 'BAD_AGENT');
    if (platform && dept !== 'platform') throw new HubError('A platform agent belongs to the "platform" department.', 'BAD_AGENT');

    const agent = Object.freeze({
      id, name: name.trim(), department: dept, role: engineRole, profile: profile ?? null,
      platform, catalogue: engineRole === null && !platform, catalogueReason,
      skills: Object.freeze([...skills]), lead: lead === true, needsLive: needsLive === true,
      permissions: Object.freeze({ ...LOCKED }),
    });
    agents.set(id, agent);
    live.set(id, { state: 'idle', reason: null, lastResult: null, load: 0 });
    emit({ type: 'agent.registered', agent: id, department: dept, runnable: engineRole !== null });
    return agent;
  }

  const need = (id) => {
    if (!agents.has(id)) throw new HubError(`Unknown agent "${String(id).slice(0, 40)}".`, 'UNKNOWN_AGENT');
    return agents.get(id);
  };

  // The one honest state of an agent.
  function status(id) {
    const a = need(id);
    const s = live.get(id);
    let state = s.state;
    let reason = s.reason;
    if (a.needsLive) { state = 'locked'; reason = 'It needs live AI calls, which are locked (Stage 1).'; }
    else if (a.catalogue) { state = 'catalogue-only'; reason = a.catalogueReason ?? 'Catalogue entry only: no engine role runs it yet.'; }
    else if (a.platform && state === 'idle') reason = 'Platform agent: it plans and reports, it writes no content.';
    return { id, state, reason, lastResult: s.lastResult, load: s.load };
  }

  const canRun = (id) => {
    const a = need(id);
    return a.role !== null && !a.needsLive && live.get(id).state !== 'blocked';
  };

  function setWorking(id, on) {
    const s = live.get(need(id).id);
    s.load = Math.max(0, s.load + (on ? 1 : -1));
    if (s.state !== 'blocked') s.state = s.load > 0 ? 'working' : 'idle';
  }
  function record(id, ok, summary) {
    live.get(need(id).id).lastResult = { ok, summary: String(summary).slice(0, 200), at: iso() };
  }
  function markBlocked(id, reason) {
    const s = live.get(need(id).id);
    s.state = 'blocked';
    s.reason = String(reason).slice(0, 200);
    emit({ type: 'agent.blocked', agent: id, reason: s.reason });
  }
  // The owner (through the app) clears a block.
  function unblock(id) {
    const s = live.get(need(id).id);
    s.state = s.load > 0 ? 'working' : 'idle';
    s.reason = null;
  }

  // Picks the best agent to run an engine role. Deterministic:
  // skill match first, then lowest load, then id. Blocked, locked and catalogue agents are never chosen.
  function pick({ role, department, skill } = {}) {
    const pool = [...agents.values()].filter((a) => a.role !== null
      && (role === undefined || a.role === role)
      && (department === undefined || a.department === department)
      && canRun(a.id));
    pool.sort((x, y) => (Number(y.skills.includes(skill)) - Number(x.skills.includes(skill)))
      || (live.get(x.id).load - live.get(y.id).load) || (x.id < y.id ? -1 : 1));
    return pool[0] ?? null;
  }

  // A request for a wider permission. DATA ONLY: it grants nothing, and even with an
  // approval record attached the permission stays locked in this delivery.
  function requestGrant(agentId, permission, why) {
    need(agentId);
    if (!Object.hasOwn(LOCKED, permission)) throw new HubError(`Unknown permission "${String(permission).slice(0, 20)}".`, 'BAD_GRANT');
    const record1 = { requestId: `grant-${grants.length + 1}`, agent: agentId, permission, why: String(why ?? '').slice(0, 200), requestedAt: iso(), approval: null, effective: false, note: 'Needs an owner approval record, and grants are locked in this delivery.' };
    grants.push(record1);
    emit({ type: 'grant.requested', agent: agentId, permission });
    return { ...record1 };
  }
  function attachApproval(requestId, approval) {
    const g = grants.find((x) => x.requestId === requestId);
    if (!g) throw new HubError('No such grant request.', 'BAD_GRANT');
    if (approval === null || typeof approval !== 'object' || typeof approval.owner !== 'string' || typeof approval.at !== 'string') throw new HubError('An approval record needs { owner, at }.', 'BAD_GRANT');
    g.approval = { owner: approval.owner.slice(0, 60), at: approval.at.slice(0, 40) };
    g.effective = false; // still nothing is granted
    return { ...g };
  }

  const effectivePermissions = (id) => ({ ...need(id).permissions });

  if (seed) {
    register({ id: 'chief-orchestrator', name: 'Chief orchestrator', role: 'chief-orchestrator', lead: true });
    for (const p of PROFILE_LIST) {
      register({ id: p.id, name: p.name, profile: p.id, needsLive: p.department === 'media-generation' });
    }
  }

  return Object.freeze({
    register, get: (id) => need(id), has: (id) => agents.has(id), status, canRun, pick,
    list: () => [...agents.values()].map((a) => ({ ...a, skills: [...a.skills], status: status(a.id) })),
    setWorking, record, markBlocked, unblock, requestGrant, attachApproval, effectivePermissions,
    grants: () => grants.map((g) => ({ ...g })),
  });
}
