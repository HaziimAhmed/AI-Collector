// The campaign workflow: strict stages, owner-typed numbers, single-use approval, mock launch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from '../src/store/store.mjs';
import { projects, permissions, campaign, PlatformError } from '../src/platform/index.mjs';

// A clock the tests control: it moves 1 ms on every read, and can jump forward.
function setup() {
  let t = Date.UTC(2026, 11, 14, 9, 0, 0);
  const clock = { jump: (ms) => { t += ms; } };
  const s = openStore(':memory:', { now: () => new Date(t++).toISOString() });
  const p = projects.create(s, 'Invented project');
  return { s, p, clock };
}
const code = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof PlatformError, `expected PlatformError, got ${e}`); return e.code; } assert.fail('expected an error'); };
const cfg = (over = {}) => ({ budget: { amount: 200, currency: 'egp' }, durationDays: 5, totalSpendLimit: 1000, channels: ['meta', 'google'], audience: 'Invented audience description', creativeRefs: ['asset-1'], ...over });
const allow = (s, p, ...channels) => channels.forEach((c) => permissions.setAllowed(s, p, c, true));

// Brings a new campaign to the given stage (review, edit, launched-mock, cancelled...).
function toStage(s, p, stage) {
  const id = campaign.createCampaign(s, { projectId: p, name: 'Camp', brief: { goal: 'Invented goal' } });
  if (stage === 'create') return id;
  if (stage === 'cancelled') { campaign.cancel(s, id); return id; }
  campaign.configure(s, id, cfg());
  if (stage === 'configure') return id;
  campaign.submitForReview(s, id);
  if (stage === 'review') return id;
  if (stage === 'edit') { campaign.edit(s, id, { name: 'Camp 2' }); return id; }
  if (stage === 'launched-mock') {
    allow(s, p, 'meta', 'google');
    campaign.launch(s, { campaignId: id, approvalId: campaign.approveLaunch(s, id) });
    return id;
  }
  throw new Error('unknown stage');
}
const reviewed = (s, p) => { const id = toStage(s, p, 'review'); allow(s, p, 'meta', 'google'); return { id, approvalId: campaign.approveLaunch(s, id) }; };

test('happy path: create, configure, review, approve, mock launch', () => {
  const { s, p } = setup();
  const id = campaign.createCampaign(s, { projectId: p, name: 'Spring', brief: { goal: 'Invented goal' } });
  let c = campaign.get(s, id);
  assert.equal(c.stage, 'create');
  assert.deepEqual(c.config, {}); // nothing is filled in for the owner
  c = campaign.configure(s, id, cfg());
  assert.equal(c.stage, 'configure');
  assert.equal(c.config.plannedSpend, 1000);
  assert.equal(c.config.budget.currency, 'EGP');
  c = campaign.submitForReview(s, id);
  assert.equal(c.stage, 'review');
  assert.match(c.reviewHash, /^[0-9a-f]{64}$/);
  assert.equal(campaign.reviewSummary(s, id).plannedSpend, 1000);
  allow(s, p, 'meta', 'google');
  const approvalId = campaign.approveLaunch(s, id);
  assert.equal(s.getApproval(approvalId).textHash, c.reviewHash); // the approval is for exactly this review
  const result = campaign.launch(s, { campaignId: id, approvalId });
  assert.equal(result.stage, 'launched-mock');
  assert.equal(result.mock, true);
  assert.match(result.message, /Nothing was published/);
  assert.equal(campaign.get(s, id).stage, 'launched-mock');
  const record = s.getMockLaunch(id);
  assert.equal(record.approvalId, approvalId);
  assert.equal(record.summary.mock, true);
  assert.ok(s.getApproval(approvalId).usedAt);
  const actions = s.listAudit({ projectId: p }).map((a) => a.action).reverse();
  for (const a of ['campaign.create', 'campaign.configure', 'campaign.review', 'approval.approve', 'approval.use', 'campaign.launch', 'campaign.mock-launch-recorded']) assert.ok(actions.includes(a), a);
  assert.equal(s.integrity(), true);
  assert.equal(s.verifyAudit().ok, true);
  s.close();
});

test('every illegal stage move is refused', () => {
  const { s, p } = setup();
  // action name -> how to call it for a campaign id
  const actions = {
    configure: (id) => campaign.configure(s, id, cfg()),
    submitForReview: (id) => campaign.submitForReview(s, id),
    edit: (id) => campaign.edit(s, id, { name: 'Renamed' }),
    launch: (id) => campaign.launch(s, { campaignId: id, approvalId: 'whatever' }),
    cancel: (id) => campaign.cancel(s, id),
  };
  const legal = {
    create: ['configure', 'cancel'], configure: ['configure', 'submitForReview', 'cancel'],
    review: ['edit', 'launch', 'cancel'], edit: ['edit', 'submitForReview', 'cancel'], 'launched-mock': [], cancelled: [],
  };
  for (const [stage, ok] of Object.entries(legal)) {
    for (const name of Object.keys(actions)) {
      if (ok.includes(name)) continue;
      const id = toStage(s, p, stage);
      const before = campaign.get(s, id);
      const got = code(() => actions[name](id));
      assert.ok(['illegal_stage_move', 'wrong_stage'].includes(got), `${stage} -> ${name} gave ${got}`);
      assert.deepEqual(campaign.get(s, id), before, `${stage} -> ${name} must change nothing`);
    }
  }
  // the legal ones really work
  for (const [stage, ok] of Object.entries(legal)) {
    for (const name of ok) {
      if (name === 'launch') continue; // needs an approval: covered elsewhere
      const id = toStage(s, p, stage);
      assert.doesNotThrow(() => actions[name](id), `${stage} -> ${name}`);
    }
  }
  assert.equal(s.verifyAudit().ok, true);
  s.close();
});

test('settings: every value is typed by the owner and checked', () => {
  const { s, p } = setup();
  const id = campaign.createCampaign(s, { projectId: p, name: 'V', brief: {} });
  const bad = (over, text) => {
    const c = code(() => campaign.configure(s, id, cfg(over)));
    assert.equal(c, 'invalid_input', JSON.stringify(over));
    assert.equal(campaign.get(s, id).stage, 'create'); // nothing saved
    if (text) assert.throws(() => campaign.configure(s, id, cfg(over)), text);
  };
  for (const amount of [0, -5, NaN, Infinity, '200', null, undefined, {}, [200], 1e12]) bad({ budget: { amount, currency: 'EGP' } });
  for (const currency of ['EG', 'EGPX', 'E1P', 123, '', null, undefined]) bad({ budget: { amount: 200, currency } });
  for (const durationDays of [0, -1, 1.5, '5', NaN, Infinity, null, undefined, 4000]) bad({ durationDays });
  for (const totalSpendLimit of [0, -1, NaN, Infinity, '1000', null, undefined]) bad({ totalSpendLimit });
  bad({ totalSpendLimit: 999.99 }, /planned spend is above your total limit/);
  bad({ budget: 200 });
  bad({ budget: undefined });
  bad({ channels: [] });
  bad({ channels: ['meta', 'meta'] });
  bad({ channels: ['bad channel'] });
  bad({ channels: 'meta' });
  bad({ audience: '' });
  bad({ audience: undefined });
  bad({ audience: 'call 01001234567' });
  bad({ creativeRefs: 'asset' });
  bad({ creativeRefs: [42] });
  bad({ creativeRefs: ['C:\\Users\\someone\\secret.png'] });
  bad({ defaultBudget: 100 }); // unknown setting
  assert.equal(code(() => campaign.configure(s, id, {})), 'invalid_input'); // nothing is filled in
  assert.equal(code(() => campaign.configure(s, id, null)), 'invalid_input');
  assert.equal(code(() => campaign.configure(s, id, [])), 'invalid_input');
  // exact limit is fine, and so is a decimal sum that floats get slightly wrong
  assert.equal(campaign.configure(s, id, cfg({ totalSpendLimit: 1000 })).config.plannedSpend, 1000);
  assert.equal(campaign.configure(s, id, cfg({ budget: { amount: 0.1, currency: 'usd' }, durationDays: 3, totalSpendLimit: 0.3 })).config.plannedSpend, 0.3);
  s.close();
});

test('create validates name, brief and project', () => {
  const { s, p } = setup();
  assert.equal(code(() => campaign.createCampaign(s, { projectId: p, name: '', brief: {} })), 'invalid_input');
  assert.equal(code(() => campaign.createCampaign(s, { projectId: 'missing', name: 'x' })), 'not_found');
  assert.equal(code(() => campaign.createCampaign(s, { projectId: p, name: 'x', brief: 'text' })), 'invalid_input');
  assert.equal(code(() => campaign.createCampaign(s, { projectId: p, name: 'x', brief: { apiKey: 'test-key-not-real-0001' } })), 'invalid_input');
  assert.equal(code(() => campaign.createCampaign(s, { projectId: p, name: 'x', brief: { note: 'mail a@b.org' } })), 'invalid_input');
  s.setArchived(p, true);
  assert.equal(code(() => campaign.createCampaign(s, { projectId: p, name: 'x', brief: {} })), 'store_error');
  s.close();
});

test('edit after review: back to edit, version up, hash and approval stop counting', () => {
  const { s, p } = setup();
  const { id, approvalId } = reviewed(s, p);
  const first = campaign.get(s, id);
  const edited = campaign.edit(s, id, { config: { durationDays: 4 } });
  assert.equal(edited.stage, 'edit');
  assert.equal(edited.version, first.version + 1);
  assert.equal(edited.reviewHash, null);
  assert.equal(edited.config.plannedSpend, 800);
  assert.equal(code(() => campaign.launch(s, { campaignId: id, approvalId })), 'wrong_stage');
  // edits are validated like the first setup
  assert.equal(code(() => campaign.edit(s, id, { config: { totalSpendLimit: 10 } })), 'invalid_input');
  assert.equal(code(() => campaign.edit(s, id, { config: { budget: { amount: -1, currency: 'EGP' } } })), 'invalid_input');
  assert.equal(code(() => campaign.edit(s, id, {})), 'invalid_input');
  // send it back to review: the OLD approval no longer fits
  const again = campaign.submitForReview(s, id);
  assert.notEqual(again.reviewHash, first.reviewHash);
  assert.equal(code(() => campaign.launch(s, { campaignId: id, approvalId })), 'approval_changed');
  assert.equal(s.getApproval(approvalId).usedAt, null); // the old approval was not used up
  // a new approval for the new version works
  const fresh = campaign.approveLaunch(s, id);
  assert.equal(campaign.launch(s, { campaignId: id, approvalId: fresh }).stage, 'launched-mock');
  assert.equal(s.verifyAudit().ok, true);
  s.close();
});

test('an edit that changes nothing still raises the version and needs a new approval', () => {
  const { s, p } = setup();
  const { id, approvalId } = reviewed(s, p);
  campaign.edit(s, id, { brief: { goal: 'Invented goal' } });
  campaign.submitForReview(s, id);
  assert.equal(code(() => campaign.launch(s, { campaignId: id, approvalId })), 'approval_changed');
  s.close();
});

test('an approval cannot launch a different campaign with identical content', () => {
  const { s, p } = setup();
  const a = reviewed(s, p);
  const other = toStage(s, p, 'review');
  assert.equal(code(() => campaign.launch(s, { campaignId: other, approvalId: a.approvalId })), 'approval_changed');
  s.close();
});

test('approval is single use, bound to its action and project, and refusals do not count', () => {
  const { s, p } = setup();
  const { id, approvalId } = reviewed(s, p);
  // used elsewhere first (replay)
  const text = campaign.reviewText(campaign.get(s, id));
  const limits = { currency: 'EGP', plannedSpend: 1000, totalSpendLimit: 1000 };
  s.useApproval(approvalId, { action: 'campaign.launch', text, limits });
  assert.equal(code(() => campaign.launch(s, { campaignId: id, approvalId })), 'approval_used');
  // refused decision
  const refusedId = campaign.approveLaunch(s, id, 'refuse');
  assert.equal(code(() => campaign.launch(s, { campaignId: id, approvalId: refusedId })), 'approval_refused');
  // wrong action with the right text
  const wrong = s.recordApproval({ projectId: p, action: 'something.else', text, limits, decision: 'approve' });
  assert.equal(code(() => campaign.launch(s, { campaignId: id, approvalId: wrong })), 'approval_wrong');
  // another project's approval
  const q = projects.create(s, 'Other project');
  const foreign = s.recordApproval({ projectId: q, action: 'campaign.launch', text, limits, decision: 'approve' });
  assert.equal(code(() => campaign.launch(s, { campaignId: id, approvalId: foreign })), 'approval_wrong');
  assert.equal(code(() => campaign.launch(s, { campaignId: id, approvalId: 'nope' })), 'approval_not_found');
  assert.equal(code(() => campaign.launch(s, { campaignId: id })), 'invalid_input');
  assert.equal(campaign.get(s, id).stage, 'review');
  // a good one works once; a second launch is refused
  const good = campaign.approveLaunch(s, id);
  campaign.launch(s, { campaignId: id, approvalId: good });
  assert.equal(code(() => campaign.launch(s, { campaignId: id, approvalId: good })), 'wrong_stage');
  assert.equal(s.listAudit().filter((a) => a.action === 'campaign.mock-launch-recorded').length, 1);
  s.close();
});

test('an approval older than 10 minutes is refused and not used up', () => {
  const { s, p, clock } = setup();
  const { id, approvalId } = reviewed(s, p);
  clock.jump(10 * 60 * 1000 + 5);
  assert.equal(code(() => campaign.launch(s, { campaignId: id, approvalId })), 'approval_expired');
  assert.equal(s.getApproval(approvalId).usedAt, null);
  assert.equal(campaign.get(s, id).stage, 'review');
  const fresh = campaign.approveLaunch(s, id);
  clock.jump(9 * 60 * 1000);
  assert.equal(campaign.launch(s, { campaignId: id, approvalId: fresh }).mock, true);
  s.close();
});

test('missing publishing permission blocks the launch and keeps the approval', () => {
  const { s, p } = setup();
  const id = toStage(s, p, 'review');
  const approvalId = campaign.approveLaunch(s, id);
  assert.equal(code(() => campaign.launch(s, { campaignId: id, approvalId })), 'publish_not_allowed');
  allow(s, p, 'meta'); // google is still missing
  assert.equal(code(() => campaign.launch(s, { campaignId: id, approvalId })), 'publish_not_allowed');
  assert.equal(s.getApproval(approvalId).usedAt, null);
  assert.equal(campaign.get(s, id).stage, 'review');
  allow(s, p, 'google');
  permissions.setAllowed(s, p, 'meta', false); // the owner takes it back
  assert.equal(code(() => campaign.launch(s, { campaignId: id, approvalId })), 'publish_not_allowed');
  permissions.setAllowed(s, p, 'meta', true);
  assert.equal(campaign.launch(s, { campaignId: id, approvalId }).stage, 'launched-mock');
  s.close();
});

test('an archived project cannot launch', () => {
  const { s, p } = setup();
  const { id, approvalId } = reviewed(s, p);
  s.setArchived(p, true);
  assert.equal(code(() => campaign.launch(s, { campaignId: id, approvalId })), 'project_archived');
  assert.equal(code(() => campaign.cancel(s, id)), 'store_error');
  s.setArchived(p, false);
  assert.equal(campaign.launch(s, { campaignId: id, approvalId }).mock, true);
  s.close();
});

test('a tampered review hash or content stops the launch', () => {
  const { s, p } = setup();
  const { id, approvalId } = reviewed(s, p);
  s._db.prepare("UPDATE campaigns SET config_json = replace(config_json, '\"durationDays\":5', '\"durationDays\":50') WHERE id = ?").run(id);
  assert.equal(code(() => campaign.launch(s, { campaignId: id, approvalId })), 'review_hash_mismatch');
  assert.equal(s.getApproval(approvalId).usedAt, null);
  s.close();
});

test('launch is one all-or-nothing step', () => {
  const { s, p } = setup();
  const { id, approvalId } = reviewed(s, p);
  const original = s.insertMockLaunch;
  s.insertMockLaunch = () => { throw new Error('disk full'); };
  assert.throws(() => campaign.launch(s, { campaignId: id, approvalId }), (e) => e instanceof PlatformError && e.code === 'internal' && !/disk full/.test(e.message));
  s.insertMockLaunch = original;
  assert.equal(s.getApproval(approvalId).usedAt, null);
  assert.equal(campaign.get(s, id).stage, 'review');
  assert.equal(s.getMockLaunch(id), null);
  assert.equal(campaign.launch(s, { campaignId: id, approvalId }).mock, true);
  assert.equal(s.verifyAudit().ok, true);
  s.close();
});

test('cancel works before launch, is audited, and blocks a later launch', () => {
  const { s, p } = setup();
  for (const stage of ['create', 'configure', 'review', 'edit']) {
    const id = toStage(s, p, stage);
    assert.equal(campaign.cancel(s, id).stage, 'cancelled', stage);
  }
  const { id, approvalId } = reviewed(s, p);
  campaign.cancel(s, id);
  assert.equal(code(() => campaign.launch(s, { campaignId: id, approvalId })), 'wrong_stage');
  assert.equal(s.listAudit().filter((a) => a.action === 'campaign.cancel').length, 5);
  assert.equal(code(() => campaign.cancel(s, id)), 'illegal_stage_move');
  s.close();
});

test('every stage change leaves an audit record and the chain stays valid', () => {
  const { s, p } = setup();
  const id = toStage(s, p, 'review');
  campaign.edit(s, id, { name: 'Renamed' });
  campaign.submitForReview(s, id);
  campaign.cancel(s, id);
  const actions = s.listAudit({ projectId: p, limit: 100 }).map((a) => a.action).reverse().filter((a) => a.startsWith('campaign.'));
  assert.deepEqual(actions, ['campaign.create', 'campaign.configure', 'campaign.review', 'campaign.edit', 'campaign.review', 'campaign.cancel']);
  assert.equal(s.verifyAudit().ok, true);
  assert.equal(s.integrity(), true);
  s.close();
});

test('source scan: no network code, no connector imports, no built-in budget', () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'platform');
  const files = readdirSync(dir).filter((f) => f.endsWith('.mjs'));
  assert.ok(files.length >= 10);
  for (const f of files) {
    const text = readFileSync(path.join(dir, f), 'utf8');
    const imports = [...text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
    for (const spec of imports) {
      assert.ok(!/^(node:)?(http|https|http2|net|tls|dgram|dns|child_process|worker_threads|cluster)$/.test(spec), `${f} imports ${spec}`);
      assert.ok(!/connector|hub|bridge|fetch|axios|undici|ws$/i.test(spec), `${f} imports ${spec}`);
    }
    assert.ok(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|globalThis\.fetch|\bhttps?:\/\//.test(text), `${f} has network code or a web address`);
    assert.ok(!/\b1,?500\b/.test(text), `${f} holds a hardcoded 1500`);
    assert.ok(!/default\w*(budget|spend|limit|duration)|(budget|spend|limit|duration)\w*default/i.test(text), `${f} has a default budget`);
    assert.ok(!/\b(amount|budget|durationDays|totalSpendLimit|dailyBudget)\s*[:=]\s*\d/.test(text), `${f} sets a budget number`);
  }
});
