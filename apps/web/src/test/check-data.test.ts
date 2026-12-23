// The pre-flight checker for real files (scripts/check-data.mjs). It runs the same
// engine code as the app, offline, and must never print a value from the file.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const APP = resolve(__dirname, '../..');
const ENGINE = resolve(APP, '../..');
const have = existsSync(join(ENGINE, 'src/intel/contract.mjs'));
const dir = mkdtempSync(join(tmpdir(), 'check-data-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function run(args: string[]) {
  const r = spawnSync(process.execPath, [join(APP, 'scripts/check-data.mjs'), ...args], { encoding: 'utf8', cwd: APP });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}
const tmp = (name: string, text: string) => { const p = join(dir, name); writeFileSync(p, text); return p; };
const template = (name: string) => join(APP, 'public/templates', name);

describe.skipIf(!have)('scripts/check-data.mjs', () => {
  it('the invented Ads Manager template is ready, and the numbers are the recorded baseline', () => {
    const r = run(['ads', template('ads-manager-template.csv'), '--target', '60']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('READY');
    expect(r.out).toContain('Totals: spend 1840, impressions 142000, clicks 1845, leads 18, WhatsApp conversations 18.');
    expect(r.out).toContain('keep 2, stop 2, wait 2, fix 1');
  });

  it('without a target it says why there are no Keep, Fix, Stop or Wait suggestions', () => {
    const r = run(['ads', template('ads-manager-template.csv')]);
    expect(r.code).toBe(0);
    expect(r.out).toContain('No --target given');
  });

  it('the invented lead template is ready, with one verdict per ad set', () => {
    const r = run(['leads', template('leads-template.csv')]);
    expect(r.code).toBe(0);
    expect(r.out).toContain('Leads read: 125. With a decision: 105. Qualified: 42 (40%).');
    expect(r.out).toContain('Interest - Photography: 50 decided, 30 qualified, above-average');
    expect(r.out).toContain('Lookalike 1%: 15 decided, 6 qualified, not-enough-data');
  });

  it('refuses a file with missing columns, and says which', () => {
    const r = run(['ads', tmp('missing.csv', 'Campaign name,Results\nA,1\n')]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('NOT READY');
    expect(r.out).toContain('column: spend');
  });

  it('flags e-mails and phone numbers, and never prints the values', () => {
    const email = 'someone.private@example.com';
    const phone = '01012345678';
    const csv = `id,adSet,receivedAt,outcome,budgetFit,timeline\n${phone},Broad,2026-11-01,won,yes,now\nL-2,${email},2026-11-01,lost,no,later\n`;
    const r = run(['leads', tmp('pii.csv', csv)]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('e-mail address(es) found');
    expect(r.out).toContain('phone-like number(s) found');
    expect(r.out).not.toContain(email);
    expect(r.out).not.toContain(phone);
    expect(r.out).not.toContain('someone.private');
  });

  it('flags a bracketed phone number the engine guard does not catch, without printing it', () => {
    const phone = '(010) 0123 4567';
    const r = run(['leads', tmp('bracket.csv', `id,adSet,receivedAt,outcome\nL-1,${phone},2026-11-01,won\n`)]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('phone-like number(s) found');
    expect(r.out).not.toContain('0123');
  });

  it('catches a decimal-comma export that would read amounts wrongly', () => {
    const csv = 'Campaign name,Results,Amount spent (EGP),Impressions\nA,5,"1.234,50",1000\n';
    const r = run(['ads', tmp('comma.csv', csv)]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('decimal comma');
  });

  it('a semicolon-separated file is called out', () => {
    const r = run(['ads', tmp('semi.csv', 'Campaign name;Results;Amount spent (EGP);Impressions\nA;5;100;1000\nB;6;200;2000\n')]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('semicolon');
  });

  it('wrong usage or a missing file stops with exit code 2 and reads nothing', () => {
    expect(run([]).code).toBe(2);
    expect(run(['ads', join(dir, 'nope.csv')]).code).toBe(2);
    expect(run(['ads', template('ads-manager-template.csv'), '--target', '-5']).code).toBe(2);
  });
});
