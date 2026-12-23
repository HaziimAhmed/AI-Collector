// AI Hub: skills discovery, strict parsing, safety limits and execution through the mock.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHub } from '../src/hub/index.mjs';
import { discoverSkills, parseSkillFile, fillTemplate, LIMITS, DEFAULT_SKILLS_DIR } from '../src/hub/skills.mjs';
import { SkillError } from '../src/hub/errors.mjs';

const root = mkdtempSync(path.join(tmpdir(), 'hub-skills-'));
after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;
const makeDir = (files) => {
  const dir = path.join(root, `case-${++n}`);
  mkdirSync(dir);
  for (const [id, text] of Object.entries(files)) { mkdirSync(path.join(dir, id)); writeFileSync(path.join(dir, id, 'SKILL.md'), text); }
  return dir;
};
const good = (extra = '') => `---\nname: Test skill\ndescription: Does a test thing.\ninputs: [topic]\npermissions: [read]\n${extra}---\nWrite about {{topic}}.\n`;

test('discovery: the three sample skills in <engine>/skills are found, valid and runnable', () => {
  const list = discoverSkills({ dir: DEFAULT_SKILLS_DIR });
  assert.deepEqual(list.map((s) => s.id), ['classify-lead-note', 'draft-caption', 'summarize-brief']);
  for (const s of list) { assert.equal(s.status, 'ready', `${s.id}: ${s.reason}`); assert.ok(s.inputs.length > 0); }
  const hub = createHub();
  assert.deepEqual(hub.status().skills.map((s) => s.status), ['MOCK', 'MOCK', 'MOCK']);
  assert.ok(hub.status().skills.every((s) => !('template' in s)));
});

test('front matter: the parser is strict (no yaml), and every malformed case is a clear error', () => {
  assert.deepEqual(parseSkillFile(good()).meta, { name: 'Test skill', description: 'Does a test thing.', inputs: ['topic'], permissions: ['read'] });
  assert.equal(parseSkillFile(good().replace(/\n/g, '\r\n')).meta.name, 'Test skill'); // Windows line ends
  const bad = [
    ['no opening line', 'name: x\n---\nbody'],
    ['never closed', '---\nname: x\nbody'],
    ['unknown key', '---\nname: x\nscript: rm -rf\n---\nbody'],
    ['duplicate key', '---\nname: x\nname: y\n---\nbody'],
    ['not a list', '---\ninputs: topic\n---\nbody'],
    ['empty list item', '---\ninputs: [a,,b]\n---\nbody'],
    ['yaml nesting', '---\nname:\n  - x\n---\nbody'],
    ['control character', '---\nname: x\u0007\n---\nbody'],
  ];
  for (const [why, text] of bad) assert.throws(() => parseSkillFile(text), SkillError, why);
  assert.throws(() => parseSkillFile(42), SkillError);
});

test('validation: bad skills are listed as invalid or blocked, with the reason, and never run', async () => {
  const dir = makeDir({
    ok: good(),
    'no-name': '---\ndescription: x\ninputs: []\n---\nHi',
    'undeclared': '---\nname: U\ndescription: d\ninputs: [a]\n---\nUses {{b}}.',
    'broken-braces': '---\nname: B\ndescription: d\ninputs: [a]\n---\nUses {{a and {{ oops.',
    'bad-task': '---\nname: T\ndescription: d\ninputs: []\ntask: dance\n---\nHi',
    'wants-web': '---\nname: W\ndescription: d\ninputs: []\npermissions: [read, web]\n---\nHi',
    'wants-spend': '---\nname: S\ndescription: d\ninputs: []\npermissions: [spend]\n---\nHi',
    'malformed': '---\nname x\n---\nHi',
    'Upper-Case': good(),
  });
  const list = discoverSkills({ dir });
  const by = Object.fromEntries(list.map((s) => [s.id, s]));
  assert.equal(by.ok.status, 'ready');
  for (const id of ['no-name', 'undeclared', 'broken-braces', 'bad-task', 'malformed']) assert.equal(by[id].status, 'invalid', id);
  assert.match(by.undeclared.reason, /not a declared input/);
  for (const id of ['wants-web', 'wants-spend']) { assert.equal(by[id].status, 'blocked', id); assert.match(by[id].reason, /locked/); }
  assert.equal(by['Upper-Case'], undefined, 'an unsafe folder name is not even looked at');
  const hub = createHub({ skillsDir: dir });
  await assert.rejects(hub.runSkill('wants-web', {}), /cannot run/);
  await assert.rejects(hub.runSkill('malformed', {}), /cannot run/);
  await assert.rejects(hub.runSkill('ghost', {}), /Unknown skill/);
  assert.equal(hub.status().skills.find((s) => s.id === 'wants-web').status, 'BLOCKED');
});

test('safety: oversize files, links and path tricks are rejected, and skill text is never executed', () => {
  const dir = makeDir({ big: good() + 'x'.repeat(LIMITS.fileBytes), huge: `---\nname: H\ndescription: d\ninputs: []\n---\n${'y'.repeat(LIMITS.templateChars + 1)}` });
  const by = Object.fromEntries(discoverSkills({ dir }).map((s) => [s.id, s]));
  assert.equal(by.big.status, 'invalid');
  assert.match(by.big.reason, /larger than/);
  assert.equal(by.huge.status, 'invalid');
  // A folder with a link instead of a SKILL.md is refused. (Skipped quietly where links cannot be made.)
  const linked = path.join(root, `case-${++n}`);
  mkdirSync(path.join(linked, 'sneaky'), { recursive: true });
  writeFileSync(path.join(root, 'outside.md'), good());
  let linkMade = true;
  try { symlinkSync(path.join(root, 'outside.md'), path.join(linked, 'sneaky', 'SKILL.md')); } catch { linkMade = false; }
  if (linkMade) assert.equal(discoverSkills({ dir: linked })[0].status, 'invalid');
  // Ids from the extra list cannot contain path pieces.
  const extra = discoverSkills({ dir: null, extra: [{ id: '../../etc/passwd', name: 'n', description: 'd', inputs: [], template: 'hi' }, { id: 'fine', name: 'n', description: 'd', inputs: [], template: 'hi' }] });
  assert.equal(extra[0].status, 'invalid');
  assert.equal(extra[1].status, 'ready');
  // Code-looking text in a skill is only text: a skill whose body holds code just becomes prompt text.
  const code = discoverSkills({ dir: null, extra: [{ id: 'codey', name: 'n', description: 'd', inputs: [], template: 'process.exit(1); import("node:child_process"); ${process.env.SECRET}' }] })[0];
  assert.equal(code.status, 'ready');
  assert.equal(code.template, 'process.exit(1); import("node:child_process"); ${process.env.SECRET}');
  // A missing folder just has no skills.
  assert.deepEqual(discoverSkills({ dir: path.join(root, 'does-not-exist') }), []);
});

test('the extra list given as data is accepted, and a repeated id is rejected', () => {
  const extra = [
    { id: 'app-skill', name: 'App skill', description: 'From the app list.', inputs: ['x'], template: 'Do {{x}}.', task: 'summarize' },
    { id: 'summarize-brief', name: 'Clash', description: 'Same id as a sample.', inputs: [], template: 'hi' },
  ];
  const list = createHub({ extraSkills: extra }).status().skills;
  assert.equal(list.find((s) => s.id === 'app-skill').source, 'extra');
  assert.equal(list.find((s) => s.id === 'app-skill').status, 'MOCK');
  const clash = list.filter((s) => s.id === 'summarize-brief');
  assert.deepEqual(clash.map((s) => s.status), ['MOCK', 'BLOCKED']);
  assert.throws(() => discoverSkills({ dir: null, extra: 'nope' }), SkillError);
});

test('substitution is escaped: values cannot add placeholders, braces or control characters', () => {
  const out = fillTemplate('A {{a}} and {{b}}.', { a: '{{b}} \u0007bell', b: 'B}}' });
  assert.equal(out, 'A { {b} } bell and B} }.');
  assert.ok(!out.includes('\u0007'));
});

test('execution: fills the template, runs through router and connector (mock), audits without values', async () => {
  const events = [];
  const prompts = [];
  const hub = createHub({ audit: (e) => events.push(e), mock: { reply: (p) => { prompts.push(p); return 'A short caption.'; } } });
  const secretish = 'Free viewing on Friday';
  const out = await hub.runSkill('draft-caption', { offer: secretish, tone: 'warm' });
  assert.equal(out.simulated, true);
  assert.equal(out.text, 'A short caption.');
  assert.equal(out.route.provider, 'mock');
  assert.equal(out.route.taskClass, 'draft');
  assert.match(prompts[0], /Offer: Free viewing on Friday/);
  assert.match(prompts[0], /Tone: warm/);
  const types = events.map((e) => e.type);
  assert.ok(types.includes('skill.run') && types.includes('skill.done'));
  assert.ok(!JSON.stringify(events).includes(secretish), 'the audit holds input names, never input values');
  // Input checks.
  await assert.rejects(hub.runSkill('draft-caption', { offer: 'x' }), /"tone" must be text/);
  await assert.rejects(hub.runSkill('draft-caption', { offer: 'x', tone: 'y', sneaky: 'z' }), /Unknown input/);
  await assert.rejects(hub.runSkill('draft-caption', { offer: 'x'.repeat(LIMITS.inputChars + 1), tone: 'y' }), /longer than/);
  await assert.rejects(hub.runSkill('draft-caption', null), /must be an object/);
  // Permission check: a caller with no permissions cannot run even a read skill.
  await assert.rejects(hub.runSkill('draft-caption', { offer: 'x', tone: 'y' }, { granted: {} }), /needs permission for read/);
  assert.ok(events.some((e) => e.type === 'skill.denied'));
  // A model failure is audited and passed on.
  const failing = createHub({ audit: (e) => events.push(e), mock: { reply: () => { throw new Error('nope'); } } });
  await assert.rejects(failing.runSkill('summarize-brief', { brief: 'b' }), /provider failed/);
  assert.ok(events.some((e) => e.type === 'skill.failed'));
});
