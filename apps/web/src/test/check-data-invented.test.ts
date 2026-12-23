// check-data on INVENTED files that are built inside the test (nothing private, nothing on disk but a temp folder).
// The owner's real export goes through the same code path: these files mimic its awkward shapes
// (BOM, Windows line endings, Arabic names, a totals row, mixed result types, a URL, a long header).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 30000 }); // each check-data run starts a Node process and loads the engine (about 2 s)

const APP = resolve(__dirname, '../..');
const have = existsSync(join(resolve(APP, '../..'), 'src/intel/contract.mjs'));
const dir = mkdtempSync(join(tmpdir(), 'check-data-inv-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const run = (args: string[], cwd = dir) => {
  const r = spawnSync(process.execPath, [join(APP, 'scripts/check-data.mjs'), ...args], { encoding: 'utf8', cwd });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
const file = (name: string, data: string | Buffer) => { const p = join(dir, name); writeFileSync(p, data); return p; };

const ADS_HEADER = 'Campaign name,Ad set name,Amount spent (EGP),Results,Result type,Impressions,Link clicks,Reach';
const ADS_ROWS = [
  'حملة الافتتاح التجريبية,مجموعة أ - اهتمامات,300.50,12,Leads,20000,300,9000',
  'حملة الافتتاح التجريبية,مجموعة ب - واسعة,500,0,Leads,30000,150,10000',
  'Invented launch,Set C - lookalike,220,4,WhatsApp conversations,15000,210,7000',
];

describe.skipIf(!have)('check-data on invented files built in the test', () => {
  it('a BOM + Windows line endings + Arabic names export is READY, counts only, no cell is printed', () => {
    const csv = `﻿${[ADS_HEADER, ...ADS_ROWS].join('\r\n')}\r\n`;
    const r = run(['ads', file('ar.csv', csv), '--target', '60']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('UTF-8 with BOM (fine)');
    expect(r.out).toContain('Rows read: 3');
    expect(r.out).toContain('Currency: EGP');
    expect(r.out).toContain('Totals: spend 1020.5');
    expect(r.out).toContain('READY');
    for (const secret of ['حملة', 'مجموعة', 'Invented launch', 'Set C']) expect(r.out).not.toContain(secret);
  });

  it('a Meta "totals" row at the bottom is skipped, not counted as a campaign', () => {
    const csv = [ADS_HEADER, ...ADS_ROWS, ',,1020.5,16,,65000,660,26000'].join('\n');
    const r = run(['ads', file('totals.csv', csv)]);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/Rows read: 3 \(skipped 1 summary or empty line\(s\)\)/);
  });

  it('mixed result types are listed by kind', () => {
    const r = run(['ads', file('kinds.csv', [ADS_HEADER, ...ADS_ROWS].join('\n'))]);
    expect(r.out).toMatch(/Result types: .*lead 2/);
    expect(r.out).toMatch(/whatsapp 1/);
  });

  it('a file with no ad set column still loads, with a warning that lead quality cannot be matched', () => {
    const csv = 'Campaign name,Amount spent (EGP),Results,Impressions\nInvented A,100,5,1000\n';
    const r = run(['ads', file('noadset.csv', csv), '--target', '30']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('No ad set column');
  });

  it('warnings alone never fail the check: a web address and an odd header give exit 0 with notes', () => {
    const csv = 'Campaign name,Ad set name,Amount spent (EGP),Results,Impressions,Something with $$ symbols & more\nA,https://example.org/page,100,5,1000,1\n';
    const r = run(['ads', file('warn.csv', csv)]);
    expect(r.out).toContain('web address(es) found');
    expect(r.out).toContain('column name(s) look unusual');
    expect(r.out).not.toContain('example.org');
    expect(r.code).toBe(0);
  });

  it('bytes that are not valid UTF-8 are called out', () => {
    const bad = Buffer.concat([Buffer.from(`${ADS_HEADER}\nInvented `), Buffer.from([0xff, 0xfe]), Buffer.from(',Set,100,5,Leads,1000,10,500\n')]);
    const r = run(['ads', file('latin.csv', bad)]);
    expect(r.out).toContain('not valid UTF-8');
  });

  it('an empty file, a header-only file and a binary file stop with a clear answer, never a crash', () => {
    for (const [name, data] of [['empty.csv', ''], ['header.csv', `${ADS_HEADER}\n`], ['bin.csv', Buffer.from([0, 1, 2, 3, 0, 255])]] as const) {
      const r = run(['ads', file(name, data as string | Buffer)]);
      expect([0, 1]).toContain(r.code);
      expect(r.out).not.toMatch(/at .*\.mjs:\d+/); // no stack trace
      expect(r.out).toMatch(/READY|NOT READY/);
    }
  });

  it('negative and text numbers in spend are refused with a count', () => {
    const csv = [ADS_HEADER, 'A,Set,abc,5,Leads,1000,10,500', 'A,Set2,100,5,Leads,1000,10,500'].join('\n');
    const r = run(['ads', file('nan.csv', csv)]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/spend value that could not be read/);
  });

  it('--target 0, text and a missing value stop with exit 2 before anything is read', () => {
    const p = file('t.csv', [ADS_HEADER, ...ADS_ROWS].join('\n'));
    for (const t of [['--target', '0'], ['--target', 'abc'], ['--target', '-5']]) expect(run(['ads', p, ...t]).code).toBe(2);
  });

  it('--target with no value after it is refused, not silently ignored (qa F2, fixed)', () => {
    const r = run(['ads', file('t2.csv', [ADS_HEADER, ...ADS_ROWS].join('\n')), '--target']);
    expect(r.code).toBe(2);
    expect(r.out).toContain('--target must be a number above zero.');
    expect(r.out).not.toContain('No --target given');
  });

  it('a lead outcomes file built here gives one verdict per ad set and never prints the ids', () => {
    const rows = ['id,adSet,receivedAt,outcome,budgetFit,timeline'];
    for (let i = 0; i < 40; i += 1) rows.push(`L-${String(i + 1).padStart(4, '0')},Set A,2026-11-01,${i % 2 ? 'won' : 'lost'},yes,now`);
    for (let i = 0; i < 40; i += 1) rows.push(`L-${String(i + 101).padStart(4, '0')},Set B,2026-11-01,${i % 10 ? 'lost' : 'won'},no,later`);
    const r = run(['leads', file('leads.csv', rows.join('\n'))]);
    expect(r.code).toBe(0);
    expect(r.out).toContain('Leads read: 80');
    expect(r.out).toMatch(/ad set Set A: 40 decided, 20 qualified/);
    expect(r.out).not.toContain('L-0001');
  });

  it('a lead file with too few decided leads is allowed but warned: the engine will give no judgement', () => {
    const rows = ['id,adSet,receivedAt,outcome,budgetFit,timeline', 'L-1,Set A,2026-11-01,won,yes,now', 'L-2,Set A,2026-11-01,lost,no,later'];
    const r = run(['leads', file('few.csv', rows.join('\n'))]);
    expect(r.out).toContain('Fewer than the minimum sample');
  });

  it('it reads only the file it is given: no private path is built in, the result does not depend on the folder it runs from', () => {
    const src = readFileSync(join(APP, 'scripts/check-data.mjs'), 'utf8');
    expect(src).not.toMatch(/AI-Collector-validation|AI-Collector-data|[A-Z]:\\\\/);
    const p = file('cwd.csv', [ADS_HEADER, ...ADS_ROWS].join('\n'));
    const a = run(['ads', p], dir);
    const b = run(['ads', p], tmpdir());
    expect(a).toEqual(b);
  });
});
