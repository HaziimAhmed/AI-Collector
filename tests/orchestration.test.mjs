// The chief orchestrator and its team, tested offline with fake agents only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROLES, TASKS, LOCKED, checkRegistry } from '../src/orchestration/registry.mjs';
import { plan, run as engineRun, resolve, checkOutput, pickInputs, MAX_REVISIONS } from '../src/orchestration/orchestrator.mjs';
import { privacyReview } from '../src/orchestration/security.mjs';
import { runAudienceResearch } from '../src/intel/research.mjs';
import { analyzeCompetitors } from '../src/intel/competitors.mjs';
import { proposeAudienceTests } from '../src/intel/meta-tests.mjs';
import { buildRecommendations } from '../src/intel/recommend.mjs';
import { buildReport } from '../src/intel/report.mjs';
import { NOW, input, provider, competitorInput } from './fixtures/intel-synthetic.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const FOUNDATION = path.join(root, 'docs', 'foundation', 'agents');
const GLOBAL = path.join(homedir(), '.claude', 'agents');
const brief = input();
// These tests use fake agents, so their runners declare themselves offline.
const run = (opts = {}) => engineRun({
  ...opts,
  runner: typeof opts.runner === 'function' ? Object.assign(opts.runner, { offline: true }) : opts.runner,
});

// A fake team. Each role returns the smallest valid result of its type.
const fake = (overrides = {}) => async (id, payload) => {
  if (overrides[id]) return overrides[id](payload);
  const type = ROLES[id].outputType;
  if (ROLES[id].reviews) return { type, verdict: 'pass', issues: [] };
  if (id === 'copywriter') return { type, items: ['Invented caption one', 'Invented caption two'] };
  return { type, ok: true, id };
};

test('every role points at an agent or code that exists', () => {
  assert.deepEqual(checkRegistry(), []);
  for (const [id, role] of Object.entries(ROLES)) {
    if (role.source === 'foundation') {
      assert.ok(existsSync(path.join(FOUNDATION, `${role.agent}.md`)), `${id}: ${role.agent}`);
      if (role.also) assert.ok(existsSync(path.join(FOUNDATION, `${role.also}.md`)), `${id}: ${role.also}`);
    }
    if (role.source === 'global' && existsSync(GLOBAL)) {
      assert.ok(existsSync(path.join(GLOBAL, `${role.agent}.md`)), `${id}: ${role.agent}`);
    }
  }
});

test('only two components are new; everything else is reused', () => {
  const created = Object.entries(ROLES).filter(([, r]) => r.source === 'project-new').map(([id]) => id);
  assert.deepEqual(created.sort(), ['chief-orchestrator', 'security-privacy']);
});

test('every role has the locked permissions and nothing wider', () => {
  for (const role of Object.values(ROLES)) assert.equal(role.permissions, undefined, 'roles cannot set their own permissions');
  assert.deepEqual(Object.values(LOCKED), [false, false, false, false]);
  assert.equal(checkRegistry().filter((p) => /wider/.test(p)).length, 0);
  assert.equal(readFileSync(new URL('../src/orchestration/orchestrator.mjs', import.meta.url), 'utf8').includes('publish: true'), false);
});

test('the planner orders the work so that nothing starts before what it needs', () => {
  const order = plan('audience-plan');
  const at = (id) => order.indexOf(id);
  assert.equal(order.length, TASKS['audience-plan'].length);
  assert.ok(at('intake') < at('market-research') && at('market-research') < at('meta-audience'));
  assert.ok(at('meta-audience') < at('campaign-strategy') && at('competitor-analysis') < at('campaign-strategy'));
  assert.ok(at('campaign-strategy') < at('copywriter') && at('copywriter') < at('qa'));
  assert.ok(at('qa') < at('reporting'));
  assert.throws(() => plan('no-such-task'), /Unknown task/);
});

test('an agent receives only what it is allowed to see', () => {
  const outputs = { intake: { type: 'x' }, 'campaign-strategy': { type: 'y' }, 'market-research': { type: 'z' } };
  const forCopy = pickInputs('copywriter', { brief, outputs });
  assert.equal(forCopy.brief, undefined);
  assert.deepEqual(Object.keys(forCopy.from), ['campaign-strategy']);
  const forIntake = pickInputs('intake', { brief, outputs });
  assert.deepEqual(forIntake.brief, brief);
  assert.deepEqual(Object.keys(forIntake.from), []);
});

test('the runner is told it may not search, spend, publish or call outside', async () => {
  const seen = [];
  await run({ task: 'performance-report', runner: async (id, payload) => { seen.push(payload.allowed); return fake()(id); } });
  assert.ok(seen.length > 0 && seen.every((a) => JSON.stringify(a) === JSON.stringify(LOCKED)));
});

test('a result of the wrong type or shape is refused', () => {
  assert.match(checkOutput('intake', { type: 'wrong' }), /expected type/);
  assert.match(checkOutput('intake', null), /not an object/);
  assert.match(checkOutput('qa', { type: ROLES.qa.outputType, verdict: 'maybe' }), /verdict/);
  assert.match(checkOutput('qa', { type: ROLES.qa.outputType, verdict: 'revise' }), /issues/);
  assert.match(checkOutput('copywriter', { type: ROLES.copywriter.outputType, items: [] }), /non-empty/);
  assert.match(checkOutput('chief-orchestrator', {}), /not run by an agent/);
});

test('a result that fails its check fails only its own step, and later steps that need it are skipped', async () => {
  const report = await run({ task: 'audience-plan', brief, runner: fake({ intake: async () => ({ type: 'bad' }) }) });
  assert.equal(report.status.intake, 'failed');
  assert.equal(report.status['market-research'], 'skipped');
  assert.equal(report.decision, 'owner-review');
});

test('a transient error is retried once; a permanent one is recorded and the rest carries on', async () => {
  let tries = 0;
  const flaky = fake({ intake: async () => { tries += 1; if (tries === 1) throw Object.assign(new Error('busy'), { transient: true }); return { type: ROLES.intake.outputType, ok: true }; } });
  const once = await run({ task: 'audience-plan', brief, runner: flaky });
  assert.equal(tries, 2);
  assert.equal(once.status.intake, 'ok');

  const broken = await run({ task: 'audience-plan', brief, runner: fake({ 'competitor-analysis': async () => { throw new Error('no answer'); } }) });
  assert.equal(broken.status['competitor-analysis'], 'failed');
  assert.equal(broken.status['campaign-strategy'], 'skipped');
  assert.equal(broken.status.intake, 'ok');
  assert.equal(broken.status['market-research'], 'ok');
  assert.equal(broken.decision, 'owner-review');
});

test('a reviewer that asks for changes gets one revision, then the owner decides', async () => {
  let copies = 0;
  const once = await run({ task: 'audience-plan', brief, runner: fake({
    copywriter: async () => { copies += 1; return { type: ROLES.copywriter.outputType, items: ['v' + copies] }; },
    qa: async ({ revision }) => ({ type: ROLES.qa.outputType, verdict: revision ? 'pass' : 'revise', issues: ['tone'] }),
  }) });
  assert.equal(copies, 2);
  assert.equal(once.calls.copywriter, 2);
  assert.equal(once.decision, 'ready-for-owner-review');

  let rounds = 0;
  const stuck = await run({ task: 'audience-plan', brief, runner: fake({
    qa: async () => { rounds += 1; return { type: ROLES.qa.outputType, verdict: 'revise', issues: ['still wrong'] }; },
  }) });
  assert.equal(rounds, MAX_REVISIONS + 1);
  assert.equal(stuck.calls.copywriter, MAX_REVISIONS + 1);
  assert.equal(stuck.status.copywriter, 'needs-owner-review');
  assert.equal(stuck.decision, 'owner-review');
});

test('a block stops the work built on it', async () => {
  const report = await run({ task: 'audience-plan', brief, runner: fake({
    challenge: async () => ({ type: ROLES.challenge.outputType, verdict: 'block', issues: ['no proof of demand'] }),
  }) });
  assert.equal(report.status['campaign-strategy'], 'blocked');
  assert.equal(report.status.copywriter, 'skipped');
  assert.equal(report.decision, 'blocked');
});

test('conflicts resolve towards caution: a block beats any number of passes', () => {
  assert.equal(resolve([{ role: 'a', verdict: 'pass' }, { role: 'b', verdict: 'block' }]).decision, 'blocked');
  assert.equal(resolve([{ role: 'a', verdict: 'pass' }, { role: 'b', verdict: 'revise' }]).decision, 'owner-review');
  assert.equal(resolve([{ role: 'a', verdict: 'pass' }, { role: 'b', verdict: 'pass' }]).decision, 'ready-for-owner-review');
  assert.equal(resolve([{ role: 'a', verdict: 'approve' }]).decision, 'owner-review');
  assert.equal(resolve([]).decision, 'ready-for-owner-review');
});

test('personal data or a secret in any output blocks the decision', async () => {
  assert.equal(privacyReview({ a: { text: 'Clean text.' } }).verdict, 'pass');
  for (const leak of ['write to someone@example.org', 'key sk-ant-api03-INVENTED-TEST-VALUE-0000', 'folder C:\\Users\\someone\\x']) {
    assert.equal(privacyReview({ a: { text: leak } }).verdict, 'block', leak);
  }
  const report = await run({ task: 'performance-report', runner: fake({
    'data-analyst': async () => ({ type: ROLES['data-analyst'].outputType, ok: true, note: 'mail someone@example.org' }),
  }) });
  assert.equal(report.privacy.verdict, 'block');
  assert.equal(report.decision, 'blocked');
});

test('lead and performance tasks run without the audience chain', async () => {
  const lead = await run({ task: 'lead-review', leads: [{ id: 'l1' }], runner: fake() });
  assert.deepEqual(Object.keys(lead.status).sort(), ['data-analyst', 'lead-intelligence', 'reporting']);
  const perf = await run({ task: 'performance-report', runner: fake() });
  assert.deepEqual(Object.keys(perf.status).sort(), ['data-analyst', 'reporting']);
  assert.equal(perf.live, false);
  assert.equal(perf.published, false);
});

test('bad setup is refused before any agent runs', async () => {
  let ran = 0;
  const counting = async () => { ran += 1; return {}; };
  await assert.rejects(run({ task: 'audience-plan', brief }), /runner function/);
  await assert.rejects(run({ task: 'audience-plan', brief: { product: '' }, runner: counting }), /not valid/);
  await assert.rejects(run({ task: 'audience-plan', brief, runner: counting, maxRevisions: 9 }), /maxRevisions/);
  await assert.rejects(run({ task: 'missing', runner: counting }), /Unknown task/);
  assert.equal(ran, 0);
});

test('a full offline run uses the real research engine and produces a report', async () => {
  const runner = async (id, { inputs }) => {
    switch (id) {
      case 'intake': return { type: ROLES.intake.outputType, ok: true, restated: inputs.brief.product };
      case 'market-research': return runAudienceResearch(inputs.brief, provider(), { now: NOW });
      case 'competitor-analysis': return analyzeCompetitors(competitorInput(), { now: NOW });
      case 'meta-audience': return proposeAudienceTests(inputs.from['market-research'], { targetCost: 5, now: NOW });
      case 'campaign-strategy': return buildRecommendations({ plan: inputs.from['meta-audience'] }, { now: NOW });
      case 'challenge': return { type: ROLES.challenge.outputType, verdict: 'pass', issues: [] };
      case 'copywriter': return { type: ROLES.copywriter.outputType, items: ['Invented caption'] };
      case 'qa': return { type: ROLES.qa.outputType, verdict: 'pass', issues: [] };
      case 'reporting': return buildReport({
        research: inputs.from['market-research'], plan: inputs.from['meta-audience'],
        competitors: inputs.from['competitor-analysis'], recommendations: inputs.from['campaign-strategy'],
      }, { now: NOW });
      default: throw new Error(`no fake for ${id}`);
    }
  };
  const report = await run({ task: 'audience-plan', brief, runner });
  assert.ok(Object.values(report.status).every((s) => s === 'ok'), JSON.stringify(report.status));
  assert.equal(report.outputs.reporting.type, 'ai-collector-report');
  assert.equal(report.privacy.verdict, 'pass');
  assert.equal(report.decision, 'ready-for-owner-review');
  assert.equal(report.published, false);
});

test('repeated runs share no state', async () => {
  const first = await run({ task: 'performance-report', runner: fake() });
  const second = await run({ task: 'performance-report', runner: fake() });
  assert.deepEqual(first.calls, second.calls);
  assert.notEqual(first.outputs, second.outputs);
  assert.deepEqual(Object.keys(first.outputs).sort(), Object.keys(second.outputs).sort());
});

test('the orchestration code reads no files, opens no connections and holds no keys', () => {
  const dir = path.join(root, 'src', 'orchestration');
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.mjs'))) {
    const code = readFileSync(path.join(dir, file), 'utf8');
    assert.doesNotMatch(code, /node:(fs|net|http|https|child_process|os|dns|tls)|\bfetch\s*\(|process\.env|console\./, file);
    assert.doesNotMatch(code, /approvedStage|api[_-]?key|ANTHROPIC|sk-ant/i, file);
  }
});

test('a live runner needs the owner\'s approval of the exact task and order before any agent runs', async () => {
  let calls = 0;
  const live = async (id) => { calls += 1; return fake()(id); };
  for (const approve of [undefined, async () => false, async () => 'approve', async () => { throw new Error('closed'); }]) {
    await assert.rejects(engineRun({ task: 'performance-report', runner: live, approve }), /Not approved/);
  }
  assert.equal(calls, 0);
  let shown;
  const report = await engineRun({ task: 'performance-report', runner: live, approve: async (what) => { shown = what; return true; } });
  assert.deepEqual(shown.order, ['data-analyst', 'reporting']);
  assert.deepEqual(shown.allowed, { ...LOCKED });
  assert.equal(calls, 2);
  assert.equal(report.live, true);
  assert.equal(report.published, false);
});

test('an offline runner is reported as not live and needs no approval', async () => {
  const report = await run({ task: 'performance-report', runner: fake() });
  assert.equal(report.live, false);
});
