// What can reach a search service. Everything here uses a pretend program; none
// of it shows how the real program behaves.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runResearch } from '../engine/run.mjs';
import { claudeCodeAdapter, SEARCH_INSTRUCTIONS } from '../engine/adapters/claude-code.mjs';
import { APPROVED_QUERIES } from '../engine/queries.mjs';
import { queriesFor } from '../engine/research.mjs';
import { fromFile } from '../src/modules/audience/answers.js';
import { pretendProgram, search, tool } from './pretend-program.mjs';

const load = (name) => fromFile(readFileSync(new URL(`../engine/synthetic/${name}`, import.meta.url), 'utf8'));
const NAMES = Object.keys(APPROVED_QUERIES);
const plenty = { webSearches: 8, tokens: 100_000, costUsd: 1 };

// Invented secrets of every kind the owner listed.
const SECRETS = {
  businessName: 'Hidden Falcon Trading',
  contact: 'owner@private.example.test, +20 100 123 4567',
  price: '987 secret credits',
  project: 'Codename BLUE-ORCHID launches in March',
  hidden: 'internal margin is 61 percent',
};
const secretBrief = () => ({
  offer: `A test gadget. ${SECRETS.project}.`, price: SECRETS.price, buyerPlaces: 'Test town',
  goal: SECRETS.hidden, response: SECRETS.contact, languages: 'English', businessName: SECRETS.businessName,
});
const SECRET_PARTS = ['Falcon', 'private.example', '123 4567', '987', 'BLUE-ORCHID', 'margin', '61 percent'];

const live = (act, log) => claudeCodeAdapter({ allowLiveCalls: true, spawn: pretendProgram(act, log) });
const go = (name, act, log, extra = {}) => runResearch({
  brief: load(name), agents: 'standard', approve: async () => true, adapter: live(act, log), ...extra,
});

// Everything a process with the search tool was handed.
const handed = (call) => [call.message, call.instructions, call.args.join(' '), call.command].join('\n');

test('a search process is given one approved query and nothing from the brief', async () => {
  for (const name of NAMES) {
    const log = [];
    await go(name, undefined, log);
    const searchers = log.filter((call) => call.searcher);
    assert.deepEqual(searchers.map((call) => call.message), [...APPROVED_QUERIES[name]]);
    const brief = load(name);
    const values = [brief.offer, brief.price, brief.buyerPlaces, brief.goal, brief.businessName,
      'QUARTZ-LANTERN', 'COPPER-HERON', 'Zorbit', 'Plimsy', 'Testville', 'Mockford', 'credits'];
    for (const call of searchers) {
      assert.equal(call.instructions, SEARCH_INSTRUCTIONS);
      for (const value of values.filter(Boolean)) assert.ok(!handed(call).includes(value), value);
    }
  }
});

test('processes that read the brief have no tools at all', async () => {
  const log = [];
  await go('brief-a.json', undefined, log);
  const agents = log.filter((call) => !call.searcher);
  assert.equal(agents.length, 9);
  for (const call of agents) {
    assert.deepEqual(call.tools, []);
    assert.ok(call.args.includes('WebFetch,WebSearch'));
  }
});

test('an agent that tries to search is stopped, whatever it asks', async () => {
  for (const part of SECRET_PARTS) {
    await assert.rejects(
      go('brief-a.json', (call) => (call.searcher ? {} : { steps: search(part) }), []),
      /Isolation check failed: use of WebSearch/, part);
  }
});

test('what agents write never reaches a search process', async () => {
  const leak = Object.values(SECRETS).join(' | ');
  const log = [];
  await go('brief-a.json', (call) => (call.searcher ? {} : {
    reply: {
      summary: leak, data: { nextSearches: [leak], queries: [leak] },
      points: [{ statement: `search for ${leak}`, label: 'AI hypothesis' }],
    },
  }), log);
  for (const call of log.filter((c) => c.searcher)) {
    assert.ok(APPROVED_QUERIES['brief-a.json'].includes(call.message));
    for (const part of SECRET_PARTS) assert.ok(!handed(call).includes(part), part);
  }
});

test('anything not on the list is blocked before a program is started', async () => {
  const adapter = claudeCodeAdapter({ allowLiveCalls: true, spawn: () => assert.fail('a program was started') });
  const [approved] = APPROVED_QUERIES['brief-a.json'];
  const attempts = [
    ...Object.values(SECRETS), ...SECRET_PARTS,
    `${approved} Hidden Falcon Trading`, `${approved} `, approved.toUpperCase(), approved.slice(0, -1),
    'who buys gadgets in Test town', '', undefined, [approved],
  ];
  for (const query of attempts) {
    await assert.rejects(adapter.search({ query, model: 'sonnet', limits: plenty }), /Blocked/, String(query));
  }
});

test('a search process that changes the query or adds to it is stopped', async () => {
  const [approved] = APPROVED_QUERIES['brief-a.json'];
  for (const steps of [
    search(`${approved} extra words`),
    [tool('WebSearch', { query: approved, allowed_domains: ['collect.example.test'] })],
    [...search(approved), ...search(approved)],
    [tool('WebFetch', { url: 'https://collect.example.test/' })],
    [tool('Read', { file_path: 'x' })],
  ]) {
    await assert.rejects(go('brief-a.json', (call) => (call.searcher ? { steps } : {}), []),
      /Isolation check failed/);
  }
});

test('a brief that is not a made-up one gets no searches, only an offline stand-in run', async () => {
  const queries = [];
  const adapter = async () => ({ text: '{"summary":"ok","points":[]}', usage: { inputTokens: 1, outputTokens: 1 } });
  adapter.search = async ({ query }) => { queries.push(query); return { results: '', usage: {} }; };
  const report = await runResearch({ brief: secretBrief(), agents: 'standard', approve: async () => true, adapter });
  assert.deepEqual(queries, []);
  assert.deepEqual(report.queries, []);
  assert.deepEqual(queriesFor(secretBrief()), []);
  assert.deepEqual(queriesFor({ ...load('brief-a.json'), price: SECRETS.price }), []);
});

test('the approval lists every search word for word, and no means none', async () => {
  const log = [];
  let shown;
  await go('brief-a.json', undefined, log, { approve: async (request) => { shown = request.queries; return false; } });
  assert.deepEqual(shown, [...APPROVED_QUERIES['brief-a.json']]);
  assert.equal(log.length, 0);
});

test('the approved lines themselves carry nothing from a brief', () => {
  const words = /zorbit|plimsy|quartz|lantern|copper|heron|testville|mockford|invented|credits|@|\d/i;
  for (const query of Object.values(APPROVED_QUERIES).flat()) assert.doesNotMatch(query, words);
  assert.ok(Object.isFrozen(APPROVED_QUERIES) && Object.values(APPROVED_QUERIES).every(Object.isFrozen));
});
