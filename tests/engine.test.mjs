// Checks the research engine (step F3) with a stand-in engine. No AI is called.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { loadFoundation } from '../engine/load.mjs';
import { makePlan, PRESETS } from '../engine/plan.mjs';
import { buildMessage } from '../engine/messages.mjs';
import { readResult, applyChanges } from '../engine/results.mjs';
import { runResearch } from '../engine/run.mjs';
import { claudeCodeAdapter, buildArguments, buildEnvironment, isolationProblems } from '../engine/adapters/claude-code.mjs';
import { resolveLimits, reachedLimit, emptyTotals } from '../engine/limits.mjs';
import { costOf, estimate } from '../engine/estimate.mjs';
import { askInTerminal } from '../engine/approval.mjs';
import { isSynthetic } from '../engine/synthetic.mjs';
import { rehearsalAdapter } from '../engine/adapters/rehearsal.mjs';
import { fromFile } from '../src/modules/audience/answers.js';
import { execFileSync } from 'node:child_process';

const brief = (extra = {}) => ({
  offer: 'Test item', price: '10 units', buyerPlaces: 'Test town', goal: 'Test goal',
  response: 'Call', languages: 'English', ...extra,
});
const point = (extra = {}) => ({ statement: 'A claim', label: 'AI hypothesis', why: 'x', ...extra });
const answer = (extra = {}) => JSON.stringify({ summary: 'ok', points: [point()], ...extra });

// A stand-in engine that records what each agent was given.
function fake(replyFor = () => answer(), extraUsage = {}) {
  const seen = [];
  const adapter = async (request) => {
    const name = request.instructions.match(/# Role\n/) && agentOf(request.instructions);
    seen.push({ ...request, name });
    return { text: replyFor(name, seen.length), usage: { inputTokens: 1, outputTokens: 1, ...extraUsage } };
  };
  return { adapter, seen };
}
const yes = async () => true;
const go = (options) => runResearch({ brief: brief(), approve: yes, ...options });
const synthetic = (name) => fromFile(readFileSync(new URL(`../engine/synthetic/brief-${name}.json`, import.meta.url), 'utf8'));
const foundation = loadFoundation();
const agentOf = (instructions) => [...foundation.values()].find((a) => a.instructions === instructions).name;

test('all ten agents load with their skills', () => {
  assert.deepEqual([...foundation.keys()].sort(), [...PRESETS.full].sort());
  assert.equal(foundation.size, 10);
  for (const agent of foundation.values()) {
    assert.ok(agent.skills.length, agent.name);
    assert.match(agent.instructions, /# Rules for every agent[\s\S]*# Method[\s\S]*Exact reply of an agent/);
  }
});

test('the permanent foundation names no business, place or currency', () => {
  const folder = new URL('../docs/foundation/', import.meta.url);
  for (const file of readdirSync(folder, { recursive: true }).filter((f) => f.endsWith('.md'))) {
    assert.doesNotMatch(readFileSync(new URL(String(file).replace(/\\/g, '/'), folder), 'utf8'),
      /egypt|cairo|\bEGP\b|whatsapp|real estate/i, String(file));
  }
});

test('nothing runs unless the owner chooses the agents', () => {
  assert.throws(() => makePlan(''), /Choose the agents/);
  assert.throws(() => makePlan('everyone'), /Unknown agent/);
  assert.deepEqual(makePlan('pilot').map((s) => s.agent), PRESETS.pilot);
  assert.equal(makePlan('full').length, 11);
});

test('the business name is hidden from agents that search, unless allowed', () => {
  const named = brief({ businessName: 'Zed (Co)', offer: 'Zed (Co) test item' });
  const searching = { web: true };
  const hidden = buildMessage({ brief: named, agent: searching, earlier: [{ summary: 'zed (co)' }], task: '' });
  assert.doesNotMatch(hidden, /zed \(co\)/i);
  assert.match(buildMessage({ brief: { ...named, nameInSearch: true }, agent: searching, earlier: [], task: '' }), /Zed \(Co\)/);
  assert.match(buildMessage({ brief: named, agent: { web: false }, earlier: [], task: '' }), /Zed \(Co\)/);
});

test('a label without its evidence is downgraded', () => {
  const reply = answer({ points: [
    point({ label: 'Research finding' }),
    point({ label: 'Research finding', evidence: { link: 'https://example.org/a', date: '2026-01-01' } }),
    point({ label: 'Verified targeting option', evidence: { link: 'https://blog.example/x', date: '2026-01-01' } }),
    point({ label: 'Your information', evidence: { brief: 'budget' } }),
    point({ label: 'Your information', evidence: { brief: 'offer' } }),
    point({ label: 'Certain fact' }),
  ] });
  const result = readResult(reply, { agent: 'strategist', brief: brief(), id: 's' });
  assert.deepEqual(result.points.map((p) => p.label), ['AI hypothesis', 'Research finding',
    'AI hypothesis', 'AI hypothesis', 'Your information', 'AI hypothesis']);
  assert.throws(() => readResult('sorry', { agent: 'strategist', brief: brief(), id: 's' }), /readable/);
});

test('the verifier can remove or weaken a claim, never strengthen it', () => {
  const results = [{ points: [{ id: 'a-1', label: 'AI hypothesis' }, { id: 'a-2', label: 'Research finding' }, { id: 'a-3', label: 'AI hypothesis' }] }];
  applyChanges(results, [
    { pointId: 'a-1', action: 'relabel', label: 'Research finding' },
    { pointId: 'a-2', action: 'relabel', label: 'Needs testing' },
    { pointId: 'a-3', action: 'remove' },
  ]);
  assert.deepEqual(results[0].points.map((p) => p.label), ['AI hypothesis', 'Needs testing']);
});

test('an agent sees only what the workflow gives it', async () => {
  const { adapter, seen } = fake((name) => answer({ summary: `summary-of-${name}` }));
  const report = await go({ agents: 'standard', adapter });
  const message = (name) => seen.find((s) => s.name === name).message;
  assert.doesNotMatch(message('customer-researcher'), /summary-of-market-researcher/);
  assert.match(message('challenger'), /summary-of-strategist/);
  assert.doesNotMatch(message('meta-targeting-specialist'), /summary-of-market-researcher/);
  assert.equal(report.verified, true);
  assert.equal(report.challenged, true);
});

test('two projects never share anything', async () => {
  const first = fake((name) => answer({ summary: 'FIRSTMARK' }));
  await go({ brief: brief({ offer: 'FIRSTMARK item' }), agents: 'full', adapter: first.adapter });
  const second = fake();
  await go({ agents: 'full', adapter: second.adapter });
  assert.ok(second.seen.every((s) => !(s.message + s.instructions).includes('FIRSTMARK')));
});

const objecting = (name) => name === 'challenger'
  ? answer({ objections: [{ pointId: 'market-researcher-1', objection: 'weak', severity: 'blocking' }] })
  : answer();

test('nothing is called without a clear yes', async () => {
  for (const approve of [undefined, async () => false, async () => 'yes', async () => 1]) {
    const { adapter, seen } = fake();
    const report = await runResearch({ brief: brief(), agents: 'full', adapter, approve });
    assert.equal(seen.length, 0);
    assert.match(report.stopped, /Not approved/);
  }
});

test('the approval shows calls, tokens, time and cost before anything runs', async () => {
  const requests = [];
  const { adapter, seen } = fake();
  await go({ agents: 'standard', adapter, approve: async (r) => { requests.push(r); assert.equal(seen.length, 0); return false; } });
  const [request] = requests;
  assert.equal(request.estimate.calls, 9);
  for (const key of ['tokens', 'minutes', 'costUsd']) {
    assert.ok(request.estimate[key][0] > 0 && request.estimate[key][1] >= request.estimate[key][0], key);
  }
  assert.equal(request.limits.maxWebSearches, 8);
});

test('only a person typing "approve" at a terminal approves', async () => {
  const request = { type: 'run', agents: ['intake-analyst'], model: 'sonnet', limits: resolveLimits({}, 1),
    estimate: estimate({ brief: brief(), steps: makePlan('intake-analyst'), foundation, limits: resolveLimits({}, 1), model: 'sonnet' }) };
  const ask = (typed, isTTY) => {
    const input = Object.assign(new PassThrough(), { isTTY });
    const output = new PassThrough();
    output.resume();
    const answerPromise = askInTerminal(request, { input, output });
    setImmediate(() => input.write(typed));
    return answerPromise;
  };
  assert.equal(await ask('approve\n', false), false);
  assert.equal(await ask('yes\n', true), false);
  assert.equal(await ask('approve\n', true), true);
});

test('an extra round needs its own approval', async () => {
  const asked = [];
  const decide = (second) => async (r) => { asked.push(r.type); return r.type === 'run' || second; };

  const off = fake(objecting);
  const refused = await go({ agents: 'pilot', adapter: off.adapter, approve: decide(false) });
  assert.deepEqual(asked, ['run', 'revision']);
  assert.equal(off.seen.length, 3);
  assert.match(refused.notes[0], /not approved/);

  const on = fake(objecting);
  const report = await go({ agents: 'pilot', adapter: on.adapter, approve: decide(true) });
  assert.ok(report.agentsRun.includes('market-researcher-revised'));
  assert.equal(on.seen.length, 4);

  asked.length = 0;
  const capped = await go({ agents: 'pilot', adapter: fake(objecting).adapter, approve: decide(true), limits: { maxCalls: 3 } });
  assert.deepEqual(asked, ['run']); // never offered past the owner's limit
  assert.match(capped.notes[0], /limits/);
});

test('every limit stops the run before the next call', async () => {
  const cases = [
    [{ maxCalls: 2 }, {}, 2, /calls/],
    [{ maxTokens: 100 }, { inputTokens: 200 }, 1, /tokens/],
    [{ maxCostUsd: 0.5 }, { estimatedCostUsd: 0.6 }, 1, /cost/],
  ];
  for (const [limits, used, calls, message] of cases) {
    const { adapter, seen } = fake(undefined, used);
    const report = await go({ agents: 'standard', adapter, limits });
    assert.equal(seen.length, calls, String(message));
    assert.match(report.stopped, message);
    assert.equal(report.verified, false);
  }
  let clock = 0;
  const slow = fake();
  const report = await go({ agents: 'standard', adapter: slow.adapter, limits: { maxMinutes: 1 }, now: () => (clock += 40_000) });
  assert.match(report.stopped, /time/);
  assert.ok(slow.seen.length <= 1);
});

test('missing usage numbers or a failed call end the run', async () => {
  const silent = async () => ({ text: answer() });
  assert.match((await go({ agents: 'pilot', adapter: silent })).stopped, /usage/);
  const crash = async () => { throw new Error('boom'); };
  assert.match((await go({ agents: 'pilot', adapter: crash })).stopped, /unknown/);
  const limited = async () => { throw Object.assign(new Error('x'), { limit: 'cost', usage: { inputTokens: 7 } }); };
  const report = await go({ agents: 'pilot', adapter: limited });
  assert.match(report.stopped, /cost limit was reached during intake-analyst/);
  assert.equal(report.totals.tokens, 7);
});

test('limits, missing information and unreadable replies are reported', async () => {
  assert.throws(() => resolveLimits({ maxCostUsd: Infinity }, 1), /0 or more/);
  assert.throws(() => resolveLimits({ maxCalls: NaN }, 1), /0 or more/);
  assert.throws(() => resolveLimits({ maxSerches: 1 }, 1), /Unknown limit/);
  assert.equal(reachedLimit(emptyTotals(), resolveLimits({}, 3)), '');
  assert.equal(costOf({ inputTokens: 1_000_000, searches: 100 }, 'sonnet'), 3);
  assert.throws(() => costOf({}, 'other'), /Choose a model/);

  const blocked = fake(() => answer({ data: { canProceed: false } }));
  await go({ agents: 'full', adapter: blocked.adapter });
  assert.equal(blocked.seen.length, 1);

  const flaky = fake((name) => (name === 'market-researcher' ? 'no json' : answer()));
  assert.equal((await go({ agents: 'pilot', adapter: flaky.adapter })).failed[0].agent, 'market-researcher');

  await assert.rejects(go({ brief: {}, agents: 'pilot', adapter: fake().adapter }), /missing/);
});

test('a live run accepts only synthetic briefs', async () => {
  for (const name of ['a', 'b']) {
    assert.ok(isSynthetic(synthetic(name)));
    assert.match(synthetic(name).offer, /^SYNTHETIC TEST/);
  }
  const { adapter, seen } = fake();
  adapter.live = true;
  for (const other of [brief(), { ...synthetic('a'), price: 'a real price' }]) {
    await assert.rejects(go({ brief: other, agents: 'pilot', adapter }), /synthetic/);
  }
  assert.equal(seen.length, 0);
  await go({ brief: synthetic('a'), agents: 'pilot', adapter });
  assert.equal(seen.length, 3);
  assert.equal(claudeCodeAdapter().live, true);
});

test('the rehearsal and the preview command call no AI', async () => {
  const report = await go({ agents: 'standard', adapter: rehearsalAdapter(), approve: yes });
  assert.ok(report.totals.calls > 0);
  const out = execFileSync(process.execPath, ['engine/cli.mjs', 'rehearse', 'engine/synthetic/brief-a.json', 'pilot'],
    { cwd: new URL('..', import.meta.url), input: 'approve\n', encoding: 'utf8' });
  assert.match(out, /No person at a terminal, so the answer is no[\s\S]*Agents run: none/);
});

test('live calls are locked, and nothing in the project unlocks them', async () => {
  await assert.rejects(
    claudeCodeAdapter()({ instructions: '', message: '', web: false }), /locked until the F4/);
  for (const name of ['cli.mjs', 'run.mjs']) {
    assert.doesNotMatch(readFileSync(new URL(`../engine/${name}`, import.meta.url), 'utf8'), /allowLiveCalls|claude-code/);
  }
});

test('each run is started cut off from earlier history', () => {
  const args = buildArguments({ instructionsFile: 'i.md', tools: [], model: 'sonnet', budgetUsd: 1.5 });
  for (const flag of ['-p', '--safe-mode', '--strict-mcp-config', '--no-session-persistence']) {
    assert.ok(args.includes(flag), flag);
  }
  assert.ok(!args.includes('--continue') && !args.includes('--resume') && !args.includes('--allowedTools'));
  assert.equal(args[args.indexOf('--tools') + 1], '');
  assert.equal(args[args.indexOf('--max-budget-usd') + 1], '1.50');
  const env = buildEnvironment({ PATH: 'p', ANTHROPIC_API_KEY: 'k', CLAUDE_CONFIG_DIR: 'c' });
  assert.deepEqual(env, { PATH: 'p', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' });
});

// A pretend program that prints the given lines.
function pretend(events, folders) {
  return (command, args, options) => {
    folders.push(options.cwd);
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stdin = { end() {} };
    child.kill = () => {};
    setImmediate(() => {
      child.stdout.end(events.map((e) => JSON.stringify(e)).join('\n'));
      child.stdout.on('end', () => child.emit('close', 0));
    });
    return child;
  };
}

const init = { type: 'system', subtype: 'init', tools: [], mcp_servers: [],
  plugins: [{ name: 'cc-plugin-privacy', path: 'builtin', source: 'cc-plugin-privacy@builtin' }] };
const done = { type: 'result', result: 'hello', usage: { input_tokens: 5, output_tokens: 2 } };
const message = JSON.stringify(fromFile(readFileSync(new URL('../engine/synthetic/brief-a.json', import.meta.url), 'utf8')).offer);
const plenty = { webSearches: 2, pageReads: 2, tokens: 1000, costUsd: 1 };
const run = (events, { limits = plenty, folders = [] } = {}) =>
  claudeCodeAdapter({ allowLiveCalls: true, spawn: pretend(events, folders) })(
    { instructions: 'x', message, model: 'sonnet', limits });
const uses = (name, id) => ({ type: 'assistant', message: { id: `m${id}`, content: [{ type: 'tool_use', name, id }] } });

test('the connector itself refuses anything but a made-up brief', async () => {
  await assert.rejects(claudeCodeAdapter({ allowLiveCalls: true, spawn: () => assert.fail('started') })(
    { instructions: 'x', message: 'real business', model: 'sonnet', limits: plenty }), /made-up briefs/);
});

test('anything unexpected at start-up stops the run (pretend program)', async () => {
  const folders = [];
  assert.equal((await run([init, done], { folders })).text, 'hello');
  assert.equal(existsSync(folders[0]), false); // the temporary folder is removed

  for (const events of [
    [done],
    [{ ...init, plugins: [] }, done],
    [{ ...init, plugins: undefined }, done],
    [{ ...init, plugins: [{ ...init.plugins[0], path: 'C:\\somewhere' }] }, done],
    [{ ...init, plugins: [{ ...init.plugins[0], source: 'cc-plugin-privacy@inline' }] }, done],
    [{ ...init, tools: ['Read'] }, done],
    [{ ...init, mcp_servers: [{ name: 'mail' }] }, done],
    [init, uses('Read', 1), done],
  ]) {
    await assert.rejects(run(events), /Isolation check failed/);
  }
  assert.ok(isolationProblems({ tools: [] }, []).length);
});

test('the connector stops a call that passes a limit (pretend program)', async () => {
  const big = [init, { type: 'assistant', message: { id: 'm', content: [], usage: { input_tokens: 5000 } } }, done];
  await assert.rejects(run(big), (e) => e.limit === 'tokens');
  const dear = [init, { type: 'assistant', message: { id: 'm', content: [], usage: { output_tokens: 900 } } }, done];
  await assert.rejects(run(dear, { limits: { ...plenty, costUsd: 0.001 } }), (e) => e.limit === 'cost');
});
