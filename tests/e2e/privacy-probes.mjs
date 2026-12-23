// Focused privacy and safety probes against the engine. Invented values only.
// Run: npm run test:privacy
import { redact } from '../../engine/guard.mjs';
import { POLICY } from '../../engine/policy.mjs';
import { privacyReview } from '../../src/orchestration/security.mjs';
import { validateLeadInput } from '../../src/intel/leads.mjs';
import { run } from '../../src/orchestration/orchestrator.mjs';
import { openStore } from '../../src/store/store.mjs';
import { readFileSync } from 'node:fs';
const res = []; const pass = (n, ok, x = '') => { res.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ' | ' + x : ''}`); };
const masked = (s) => redact(s) !== s;

for (const e of ['test@example.com', 'first.last+tag@sub.example.co.uk', 'Contact: a_b@x.org now']) pass(`email masked: ${e}`, /\[email\]/.test(redact(e)) && !redact(e).includes('@'));
for (const p of ['+20 100 123 4567', '01001234567', '010-0123-4567', '(010) 0123 4567', '(+20) 100 123 4567', '100.123.4567', '٠١٠٠١٢٣٤٥٦٧']) pass(`phone masked: ${p}`, masked(p), redact(p));
for (const k of ['cost 55.19101123595506', 'CPR 196.46666666666667', 'spend 300 EGP', 'ad set B']) pass(`not masked (no false positive): ${k}`, !masked(k));
pass('privacyReview blocks an email in outputs', privacyReview({ a: { note: 'x test@example.com' } }).verdict === 'block');
pass('privacyReview passes an unrounded cost', privacyReview({ a: { cpr: 55.19101123595506 } }).verdict !== 'block');

const lead = (id) => ({ leads: [{ id, adSet: 'Set A', receivedAt: '2026-12-01T10:00:00Z', outcome: 'qualified', answers: { budgetFit: 'yes', timeline: 'now' } }] });
const idFail = (id) => JSON.stringify(validateLeadInput(lead(id))).includes('leads[0].id');
pass('lead ID L-0001 accepted', !idFail('L-0001'));
for (const id of ['01001234567', 'L-01001234567', 'mona@example.com', 'Mona Ali', '(010)01234567']) pass(`lead ID refused: ${id}`, idFail(id));

const s = openStore(':memory:');
const a = s.createProject('Invented A'), b = s.createProject('Invented B');
s.saveItem(a, { kind: 'note', title: 'a only', body: { type: 'x' } });
pass('project isolation: B has no items of A', s.listItems(b).length === 0 && s.listItems(a).length === 1);
let threw = false; try { s.saveItem(a, { kind: 'note', title: 'call 01001234567', body: {} }); } catch { threw = true; }
pass('store refuses a phone number in a saved title', threw);
const ap = s.recordApproval({ projectId: a, action: 'recommendation.stop', text: 'Stop set B', limits: {}, decision: 'approve' });
pass('approval: wrong text is refused', (() => { try { s.useApproval(ap, { action: 'recommendation.stop', text: 'Stop set C', limits: {} }); return false; } catch (e) { return /changed since approval/.test(e.message); } })());
pass('approval: wrong limits refused', (() => { try { s.useApproval(ap, { action: 'recommendation.stop', text: 'Stop set B', limits: { budget: 1 } }); return false; } catch (e) { return /changed since approval/.test(e.message); } })());
const rf = s.recordApproval({ projectId: a, action: 'recommendation.stop', text: 'Refused one', limits: {}, decision: 'refuse' });
pass('approval: a refusal can never be used', (() => { try { s.useApproval(rf, { action: 'recommendation.stop', text: 'Refused one', limits: {} }); return false; } catch (e) { return /refused/.test(e.message); } })());
pass('approval: exact text works once', (() => { try { s.useApproval(ap, { action: 'recommendation.stop', text: 'Stop set B', limits: {} }); return true; } catch (e) { console.log(e.message); return false; } })());
pass('approval: second use refused', (() => { try { s.useApproval(ap, { action: 'recommendation.stop', text: 'Stop set B', limits: {} }); return false; } catch (e) { return /already used/.test(e.message); } })());

let calls = 0; const live = async () => { calls++; return {}; };
for (const approve of [undefined, async () => false, async () => 'yes', async () => 1, async () => { throw new Error('x'); }]) {
  let refused = false; try { await run({ task: 'performance-report', runner: live, approve }); } catch (e) { refused = /Not approved/.test(e.message); }
  pass(`orchestrator gate: live runner refused when approve is ${approve ? approve.toString().slice(12, 40) : 'missing'}`, refused);
}
pass('orchestrator gate: no agent ran without approval', calls === 0);
const rep = await run({ task: 'performance-report', runner: Object.assign(async (id) => ({}), { offline: true }) }).catch((e) => ({ err: e.message }));
pass('orchestrator never returns "approved": best case is ready-for-owner-review', rep.err !== undefined || ['blocked', 'owner-review', 'ready-for-owner-review'].includes(rep.decision), rep.decision ?? rep.err);
pass('report never published', rep.err !== undefined || rep.published === false);

pass('approvedStage is 1', POLICY.approvedStage === 1);
pass('POLICY is frozen (cannot be changed at run time)', Object.isFrozen(POLICY) && (() => { try { POLICY.approvedStage = 2; } catch {} return POLICY.approvedStage === 1; })());
pass('policy file text still says approvedStage: 1', /approvedStage:\s*1\b/.test(readFileSync(new URL('../../engine/policy.mjs', import.meta.url), 'utf8')));
console.log(`\n${res.filter(Boolean).length}/${res.length} passed`); process.exit(res.every(Boolean) ? 0 : 1);
