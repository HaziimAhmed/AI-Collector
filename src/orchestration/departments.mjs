// The AI Operating System's department and agent registry. It answers three
// questions for the AI Hub and for the owner: which departments exist, which
// agent profiles belong to each, and which of them can really run today.
//
// It is a MAP, not a second planner. Planning, the review loop, the approval
// gate and the privacy check stay in orchestrator.mjs. A profile can run only
// if it points at an engine role in registry.mjs whose `runner` is true;
// "runnable" is worked out from that role, never typed in by hand. Everything
// else is a catalogue entry with a written reason. Offline: no network, no
// files, no agent is started, nothing is spent.

import { ROLES, TASKS, LOCKED } from './registry.mjs';
import { plan } from './orchestrator.mjs';
import { IntelError } from '../intel/contract.mjs';

// The six departments of the platform, in the order they are meant to be built.
// requires: things that must exist before a department's profiles could run
//   live (they are named in docs/plans/ai-os-foundations.md, not code).
export const DEPARTMENTS = Object.freeze({
  marketing: {
    order: 1, name: 'Marketing',
    purpose: 'Market and competitor research, audience tests, lead quality, performance reports.',
    requires: [],
  },
  strategy: {
    order: 2, name: 'Strategic Thinking',
    purpose: 'Decide what to test first, challenge the plan, run the numbers, say what the data supports.',
    requires: [],
  },
  writing: {
    order: 3, name: 'Writing Studio',
    purpose: 'Ad copy, captions and scripts, checked for facts and compliance before the owner sees them.',
    requires: [],
  },
  creative: {
    order: 4, name: 'Creative',
    purpose: 'Brand ideas, concepts and visual direction.',
    requires: ['an engine role for each profile (offline templates exist only in the app)'],
  },
  video: {
    order: 5, name: 'Video and Editing',
    purpose: 'Video strategy, scripts, storyboards and edit plans.',
    requires: ['an engine role for each profile'],
  },
  'media-generation': {
    order: 6, name: 'AI Image and Video Generation',
    purpose: 'Prompts and, later, generated images and video.',
    requires: ['the AI Connector (docs/plans/unified-gateway.md)', 'a provider, a key and a spending cap from the owner',
      'the owner\'s approval of each exact generation'],
  },
});

// Roles that are the platform itself, not a department's staff.
export const PLATFORM_ROLES = Object.freeze(['chief-orchestrator', 'security-privacy', 'code-review']);

const WAIT = 'Catalogue entry only: no engine role runs it yet.';

// id: the same id the app's catalogue uses, so a later parity test can compare.
// role: the engine role that runs it, or null. runnable is derived from it.
const P = (id, department, name, role = null, why = WAIT) => ({ id, department, name, role, why: role ? null : why });

const PROFILES = [
  // Marketing: the one department that is built end to end.
  P('intake', 'marketing', 'Intake analyst', 'intake'),
  P('market-research', 'marketing', 'Market researcher', 'market-research'),
  P('competitor-intelligence', 'marketing', 'Competitor analyst', 'competitor-analysis'),
  P('meta-ads', 'marketing', 'Meta audience specialist', 'meta-audience'),
  P('lead-quality', 'marketing', 'Lead quality analyst', 'lead-intelligence'),
  P('report-builder', 'marketing', 'Report builder', 'reporting'),
  P('google-ads', 'marketing', 'Google Ads specialist', null, 'Not built. Ad actions would also need the owner\'s exact approval (CLAUDE.md section 8).'),
  P('seo', 'marketing', 'SEO specialist'),
  // Strategy: the engine roles that decide and check.
  P('campaign-strategy', 'strategy', 'Campaign strategist', 'campaign-strategy'),
  P('challenger', 'strategy', 'Challenger', 'challenge'),
  P('data-analyst', 'strategy', 'Data analyst', 'data-analyst'),
  P('business-strategy', 'strategy', 'Business strategist'),
  P('decision-support', 'strategy', 'Decision support'),
  P('planning-prioritization', 'strategy', 'Planning and prioritisation'),
  // Writing: copy and its independent check.
  P('copywriter', 'writing', 'Copywriter', 'copywriter'),
  P('quality-controller', 'writing', 'Quality reviewer', 'qa'),
  P('script-writer', 'writing', 'Script writer'),
  P('social-content', 'writing', 'Social caption writer'),
  // Creative.
  P('brand-identity', 'creative', 'Brand identity'),
  P('creative-strategy', 'creative', 'Creative strategist'),
  P('graphic-design', 'creative', 'Graphic design brief writer'),
  // Video.
  P('video-strategy', 'video', 'Video strategist'),
  P('storyboard', 'video', 'Storyboard writer'),
  P('edit-planner', 'video', 'Edit planner'),
  // Media generation: blocked on the AI Connector, not just on a role.
  P('image-generation', 'media-generation', 'Image generation', null,
    'Blocked: needs the AI Connector, a provider key, a spending cap and per-run owner approval.'),
  P('video-generation', 'media-generation', 'Video generation', null,
    'Blocked: needs the AI Connector, a provider key, a spending cap and per-run owner approval.'),
];

export const PROFILE_LIST = Object.freeze(PROFILES.map((p) => Object.freeze({ ...p })));

const asRunnable = (p, roles = ROLES) => Boolean(p.role && roles[p.role]?.runner === true);

// Everything a caller needs to know about one profile. Permissions are never
// per profile: every profile gets the locked set (nothing outside, no spend).
export function describeProfile(id, list = PROFILE_LIST, roles = ROLES) {
  const p = list.find((x) => x.id === id);
  if (!p) throw new IntelError(`Unknown profile: ${id}`);
  const runnable = asRunnable(p, roles);
  return {
    id: p.id, department: p.department, name: p.name, role: p.role,
    runnable, status: runnable ? 'runnable' : 'catalogue',
    reason: runnable ? null : p.why,
    tasks: runnable ? Object.entries(TASKS).filter(([, ids]) => ids.includes(p.role)).map(([t]) => t) : [],
    permissions: { ...LOCKED },
  };
}

// One department with its profiles. A department is 'built' when every profile
// runs, 'partial' when some do, and 'catalogue' when none do.
export function describeDepartment(id, list = PROFILE_LIST, roles = ROLES) {
  const dep = DEPARTMENTS[id];
  if (!dep) throw new IntelError(`Unknown department: ${id}`);
  const profiles = list.filter((p) => p.department === id).map((p) => describeProfile(p.id, list, roles));
  const runnable = profiles.filter((p) => p.runnable).length;
  return {
    id, name: dep.name, purpose: dep.purpose, order: dep.order, requires: [...dep.requires],
    profiles, counts: { profiles: profiles.length, runnable, catalogue: profiles.length - runnable },
    status: runnable === 0 ? 'catalogue' : runnable === profiles.length ? 'built' : 'partial',
  };
}

// The whole map, departments in build order.
export function catalogue(list = PROFILE_LIST, roles = ROLES) {
  const departments = Object.keys(DEPARTMENTS)
    .sort((a, b) => DEPARTMENTS[a].order - DEPARTMENTS[b].order)
    .map((id) => describeDepartment(id, list, roles));
  const runnable = departments.reduce((n, d) => n + d.counts.runnable, 0);
  return {
    departments,
    totals: { departments: departments.length, profiles: list.length, runnable, catalogue: list.length - runnable },
    platform: PLATFORM_ROLES.map((r) => ({ role: r, job: ROLES[r].job })),
    live: false,
  };
}

// A task seen across departments: the engine's own plan(), each step labelled
// with the department and profile that owns it. This reads the planner; it
// does not plan. `runnable` is true only if every step has a runner.
export function describeTask(task, list = PROFILE_LIST, roles = ROLES) {
  const order = plan(task);
  const steps = order.map((role) => {
    const p = list.find((x) => x.role === role);
    return {
      role, department: p?.department ?? null, profile: p?.id ?? null,
      runnable: roles[role]?.runner === true && Boolean(p),
    };
  });
  const departments = [...new Set(steps.map((s) => s.department).filter(Boolean))]
    .sort((a, b) => DEPARTMENTS[a].order - DEPARTMENTS[b].order);
  return { task, order, steps, departments, runnable: steps.every((s) => s.runnable) };
}

// Checks the map itself. Returns a list of problems (empty when sound). The
// arguments exist so the tests can feed it broken data.
export function checkDepartments(list = PROFILE_LIST, roles = ROLES, tasks = TASKS, deps = DEPARTMENTS) {
  const problems = [];
  const seen = new Set();
  const used = new Map();
  for (const p of list) {
    if (seen.has(p.id)) problems.push(`duplicate profile ${p.id}`);
    seen.add(p.id);
    if (!deps[p.department]) problems.push(`${p.id} is in unknown department ${p.department}`);
    if (!p.name) problems.push(`${p.id} has no name`);
    if (p.role) {
      if (!roles[p.role]) problems.push(`${p.id} points at unknown role ${p.role}`);
      else if (roles[p.role].runner !== true) problems.push(`${p.id} points at ${p.role}, which no agent runs`);
      if (used.has(p.role)) problems.push(`role ${p.role} is used by both ${used.get(p.role)} and ${p.id}`);
      used.set(p.role, p.id);
      if (p.why) problems.push(`${p.id} is runnable but still has a not-runnable reason`);
    } else if (!p.why) {
      problems.push(`${p.id} is not runnable and says nothing about why`);
    }
    if ('permissions' in p) problems.push(`${p.id} sets its own permissions`);
  }
  for (const [id, role] of Object.entries(roles)) {
    if (role.runner === true && !used.has(id)) problems.push(`runnable role ${id} belongs to no department`);
    if (role.runner !== true && !PLATFORM_ROLES.includes(id)) problems.push(`role ${id} is not run and is not a platform role`);
  }
  for (const id of Object.keys(deps)) {
    if (!list.some((p) => p.department === id)) problems.push(`department ${id} has no profiles`);
  }
  for (const [task, ids] of Object.entries(tasks)) {
    for (const id of ids) if (!used.has(id)) problems.push(`task ${task} uses ${id}, which no profile owns`);
  }
  for (const dep of Object.values(deps)) {
    if (!Array.isArray(dep.requires)) problems.push(`${dep.name} has no requires list`);
  }
  return problems;
}
