// Guards the Meta Ads approval rule and the promise that files stay private.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));

test('the permanent Meta Ads approval rule is in the project instructions', () => {
  const rules = readFileSync(path.join(root, 'CLAUDE.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(rules, /Never publish, activate, change, pause or spend any advertising budget without the project owner's explicit approval for that exact action/);
});

// If a connection is ever added, this check must be changed on purpose,
// together with an approval step for every action that changes anything.
test('the pages send nothing over the network', () => {
  const files = readdirSync(path.join(root, 'src'), { recursive: true })
    .filter((name) => /\.(js|html)$/.test(name));
  assert.ok(files.length >= 5); // only a floor, to prove the scan finds files: metrics, report, rules, answers, i18n
  for (const name of files) {
    const code = readFileSync(path.join(root, 'src', name), 'utf8');
    assert.doesNotMatch(code, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|<form[^>]+action=|https?:\/\//, name);
  }
});
