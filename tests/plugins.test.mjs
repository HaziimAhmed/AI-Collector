// The start-up check allows one built-in privacy plugin, by name, path and
// source together, and nothing else. Nothing here starts the real program.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildArguments, isolationProblems, ALLOWED_PLUGIN } from '../engine/adapters/claude-code.mjs';

const privacy = { name: 'cc-plugin-privacy', path: 'builtin', source: 'cc-plugin-privacy@builtin' };
const problems = (plugins) => isolationProblems({ tools: [], mcp_servers: [], plugins }, []);

const MISSING = 'the built-in privacy plugin is missing';

test('the built-in privacy plugin is the only one that passes', () => {
  assert.deepEqual({ ...ALLOWED_PLUGIN }, privacy);
  assert.deepEqual(problems([privacy]), []);
  assert.deepEqual(problems([{ ...privacy, version: '1.0.0' }]), []);
});

test('a run without the privacy plugin fails closed', () => {
  assert.deepEqual(problems([]), [MISSING]);
  for (const plugins of [undefined, null, {}, privacy, 'cc-plugin-privacy']) {
    assert.deepEqual(problems(plugins), ['the plugin list is not reported', MISSING], String(plugins));
  }
  for (const wrong of [
    { ...privacy, path: 'C:\\somewhere' },
    { ...privacy, path: undefined },
    { ...privacy, source: 'cc-plugin-privacy@inline' },
    { ...privacy, source: undefined },
  ]) {
    assert.deepEqual(problems([wrong]), [MISSING, `a plugin (${wrong.source ?? wrong.name})`]);
  }
});

test('a copy of the name from anywhere else fails', () => {
  for (const fake of [
    { name: 'cc-plugin-privacy' },
    { ...privacy, path: 'C:\\Users\\x\\.claude\\plugins\\cc-plugin-privacy' },
    { ...privacy, source: 'cc-plugin-privacy@inline' },
    { ...privacy, source: 'cc-plugin-privacy@someone' },
    { ...privacy, name: 'other' },
    'cc-plugin-privacy',
    'cc-plugin-privacy@builtin',
    null,
  ]) {
    assert.equal(problems([fake]).length, 2, JSON.stringify(fake)); // wrong and missing
    assert.equal(problems([privacy, fake]).length, 1, JSON.stringify(fake));
  }
});

test('the two switched-off plugins still fail the check if they load', () => {
  for (const name of ['cc-plugin-agents-md', 'cc-plugin-plugin-authoring']) {
    const plugin = { name, path: 'builtin', source: `${name}@builtin` };
    assert.deepEqual(problems([privacy, plugin]), [`a plugin (${name}@builtin)`]);
  }
});

test('other checks still apply when the privacy plugin is present', () => {
  const found = isolationProblems({ tools: ['Read'], mcp_servers: [{ name: 'mail' }],
    memory_paths: { auto: 'x' }, plugins: [privacy] }, []);
  assert.deepEqual(found, ['tool Read', 'a connected service', 'saved memory']);
});

test('only those two plugins are switched off, and safe mode stays on', () => {
  const args = buildArguments({ instructionsFile: 'i', tools: [], model: 'sonnet', budgetUsd: 1 });
  assert.deepEqual(JSON.parse(args[args.indexOf('--settings') + 1]), { enabledPlugins: {
    'cc-plugin-agents-md@builtin': false,
    'cc-plugin-plugin-authoring@builtin': false,
  } });
  assert.ok(args.includes('--safe-mode') && args.includes('--strict-mcp-config'));
});
