// The department and agent registry: what exists, what runs, and that it is
// only a map over the engine's own roles and planner. Offline, no agents.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ROLES, TASKS, LOCKED } from '../src/orchestration/registry.mjs';
import { plan } from '../src/orchestration/orchestrator.mjs';
import {
  DEPARTMENTS, PLATFORM_ROLES, PROFILE_LIST, catalogue, describeDepartment, describeProfile, describeTask, checkDepartments,
} from '../src/orchestration/departments.mjs';

const SIX = ['marketing', 'strategy', 'writing', 'creative', 'video', 'media-generation'];
const clone = () => PROFILE_LIST.map((p) => ({ ...p }));

test('the map is sound and has exactly the six departments', () => {
  assert.deepEqual(checkDepartments(), []);
  assert.deepEqual(Object.keys(DEPARTMENTS).sort(), [...SIX].sort());
  assert.deepEqual(catalogue().departments.map((d) => d.id), SIX, 'listed in build order');
});

test('every runnable engine role belongs to exactly one department', () => {
  const runners = Object.entries(ROLES).filter(([, r]) => r.runner === true).map(([id]) => id);
  const owned = PROFILE_LIST.filter((p) => p.role).map((p) => p.role);
  assert.deepEqual([...owned].sort(), [...runners].sort());
  assert.equal(new Set(owned).size, owned.length);
  for (const id of PLATFORM_ROLES) assert.equal(ROLES[id].runner, false, `${id} is the platform, not staff`);
});

test('runnable is worked out from the engine role, never typed in', () => {
  for (const p of PROFILE_LIST) {
    assert.equal('runnable' in p, false, `${p.id} must not carry its own flag`);
    const d = describeProfile(p.id);
    assert.equal(d.runnable, Boolean(p.role && ROLES[p.role].runner));
    assert.equal(d.status, d.runnable ? 'runnable' : 'catalogue');
    assert.equal(Boolean(d.reason), !d.runnable, 'a not-runnable profile says why; a runnable one does not');
  }
  const copy = describeProfile('copywriter');
  assert.deepEqual([copy.runnable, copy.role, copy.tasks], [true, 'copywriter', ['audience-plan']]);
});

test('a profile whose role stops being a runner stops being runnable', () => {
  const roles = { ...ROLES, copywriter: { ...ROLES.copywriter, runner: false } };
  assert.equal(describeProfile('copywriter', PROFILE_LIST, roles).runnable, false);
  assert.match(checkDepartments(PROFILE_LIST, roles).join('|'), /copywriter, which no agent runs/);
});

test('department status tells the truth: marketing, strategy, writing run; the rest do not', () => {
  const by = Object.fromEntries(catalogue().departments.map((d) => [d.id, d]));
  assert.equal(by.marketing.status, 'partial');
  assert.ok(by.marketing.counts.runnable >= 6 && by.marketing.counts.catalogue >= 2);
  assert.equal(by.strategy.counts.runnable, 3);
  assert.equal(by.writing.counts.runnable, 2);
  for (const id of ['creative', 'video', 'media-generation']) {
    assert.equal(by[id].status, 'catalogue', id);
    assert.equal(by[id].counts.runnable, 0, id);
  }
  assert.ok(by['media-generation'].requires.join(' ').includes('AI Connector'));
  assert.ok(by['media-generation'].profiles.every((p) => /AI Connector/.test(p.reason)));
});

test('totals add up and the catalogue is never live', () => {
  const c = catalogue();
  assert.equal(c.totals.profiles, PROFILE_LIST.length);
  assert.equal(c.totals.runnable + c.totals.catalogue, c.totals.profiles);
  assert.equal(c.totals.runnable, Object.values(ROLES).filter((r) => r.runner).length);
  assert.equal(c.live, false);
  assert.deepEqual(c.platform.map((p) => p.role), PLATFORM_ROLES);
});

test('profiles never widen permissions: every one gets the locked set, as a copy', () => {
  for (const p of PROFILE_LIST) {
    const d = describeProfile(p.id);
    assert.deepEqual(d.permissions, LOCKED);
    assert.notEqual(d.permissions, LOCKED);
  }
  const d = describeProfile('copywriter');
  d.permissions.spend = true;
  assert.equal(LOCKED.spend, false);
  assert.equal(describeProfile('copywriter').permissions.spend, false);
  const bad = clone();
  bad[0].permissions = { spend: true };
  assert.match(checkDepartments(bad).join('|'), /sets its own permissions/);
});

test('the shared data cannot be changed from outside', () => {
  assert.ok(Object.isFrozen(DEPARTMENTS) && Object.isFrozen(PROFILE_LIST) && Object.isFrozen(PROFILE_LIST[0]));
  assert.throws(() => { 'use strict'; PROFILE_LIST[0].role = 'x'; });
  const d = describeDepartment('marketing');
  d.requires.push('x');
  assert.equal(DEPARTMENTS.marketing.requires.length, 0);
});

test('a task is seen across departments through the engine planner, not a new one', () => {
  const t = describeTask('audience-plan');
  assert.deepEqual(t.order, plan('audience-plan'), 'same order as the engine planner');
  assert.deepEqual(t.departments, ['marketing', 'strategy', 'writing']);
  assert.equal(t.runnable, true);
  assert.ok(t.steps.every((s) => s.department && s.profile && s.runnable));
  for (const task of Object.keys(TASKS)) {
    const d = describeTask(task);
    assert.deepEqual(d.order, plan(task), task);
    assert.equal(d.runnable, true, task);
  }
  assert.deepEqual(describeTask('lead-review').departments, ['marketing', 'strategy']);
  assert.throws(() => describeTask('video-ad'), /Unknown task/);
});

test('no second planner: the module has no ordering, retry, review or run logic of its own', () => {
  const src = readFileSync(new URL('../src/orchestration/departments.mjs', import.meta.url), 'utf8');
  assert.match(src, /import \{ plan \} from '\.\/orchestrator\.mjs'/);
  for (const word of ['MAX_REVISIONS', 'withRetry', 'resolve(', 'runner(', 'await ', 'fetch(', 'node:fs', 'node:child_process', 'process.env']) {
    assert.equal(src.includes(word), false, `must not contain ${word}`);
  }
});

test('broken data is caught, and so is a profile that makes a task unowned', () => {
  const problems = (list) => checkDepartments(list).join('|');
  let bad = clone();
  bad.push({ ...bad[0] });
  assert.match(problems(bad), /duplicate profile intake/);
  bad = clone(); bad[0].department = 'sales';
  assert.match(problems(bad), /unknown department sales/);
  bad = clone(); bad.find((p) => p.id === 'seo').why = '';
  assert.match(problems(bad), /seo is not runnable and says nothing about why/);
  bad = clone(); bad.find((p) => p.id === 'seo').role = 'ghost';
  assert.match(problems(bad), /unknown role ghost/);
  bad = clone(); bad.find((p) => p.id === 'copywriter').role = null; bad.find((p) => p.id === 'copywriter').why = 'x';
  assert.match(problems(bad), /runnable role copywriter belongs to no department/);
  assert.match(problems(bad), /task audience-plan uses copywriter, which no profile owns/);
  bad = clone(); bad.find((p) => p.id === 'seo').role = 'qa';
  assert.match(problems(bad), /role qa is used by both/);
  bad = clone(); bad.find((p) => p.id === 'seo').role = 'security-privacy';
  assert.match(problems(bad), /which no agent runs/);
  bad = clone().filter((p) => p.department !== 'video');
  assert.match(problems(bad), /department video has no profiles/);
  assert.match(checkDepartments(PROFILE_LIST, { ...ROLES, extra: { runner: false, needs: [] } }).join('|'), /not run and is not a platform role/);
});

test('unknown ids are refused', () => {
  assert.throws(() => describeProfile('nobody'), /Unknown profile/);
  assert.throws(() => describeDepartment('sales'), /Unknown department/);
});
