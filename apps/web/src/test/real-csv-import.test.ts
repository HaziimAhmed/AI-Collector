// REAL check 4: CSV import through the real routes of a real bridge child process.
//   POST /analyze/leads        a lead outcomes file (csv text)
//   POST /analyze/performance  an Ads Manager export (csv text)
// Fixtures: src/test/fixtures/real-ads-export-*.csv (made for this test, all invented).
// What is refused is documented in evidence/real-round-a.md (section 4).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP } from './bridge-helpers';
import { cleanup, freshDataDir, get, post, startChild, type Child } from './helpers/real-bridge';

const LONG = 120000;
const fixture = (name: string) => readFileSync(join(APP, 'src', 'test', 'fixtures', `real-ads-export-${name}.csv`), 'utf8');
const HEAD = 'id,adSet,receivedAt,outcome,budgetFit,timeline';
const leadRow = (id: string, adSet = 'Set A', outcome = 'won') => `${id},${adSet},2026-12-01T10:00:00Z,${outcome},yes,now`;
const leadsCsv = (rows: string[], eol = '\n') => [HEAD, ...rows].join(eol) + eol;
const manyLeads = (n: number) => leadsCsv(Array.from({ length: n }, (_, i) => leadRow(`L${i}`, `Set ${i % 3}`)));
const adsHead = 'Campaign name,Results,Amount spent (EGP),Impressions';

describe('REAL CSV import over HTTP', () => {
  let c: Child;
  const leads = (csv: unknown, extra: object = {}) => post(c.port, '/analyze/leads', { csv, ...extra });
  const ads = (csv: unknown, extra: object = {}) => post(c.port, '/analyze/performance', { csv, ...extra });

  beforeAll(async () => { c = await startChild(freshDataDir()); }, LONG);
  afterAll(cleanup);

  describe('leads CSV', () => {
    it('reads a normal file: LF, CRLF and a mix of both, a byte order mark, Arabic text and quoted cells', async () => {
      for (const [name, text] of Object.entries({
        lf: leadsCsv([leadRow('L1'), leadRow('L2', 'Set A', 'lost')]),
        crlf: leadsCsv([leadRow('L1'), leadRow('L2', 'Set A', 'lost')], '\r\n'),
        mixed: `${HEAD}\r\n${leadRow('L1')}\n${leadRow('L2', 'Set A', 'lost')}\r\n${leadRow('L3', 'Set A', 'pending')}`,
        bom: `﻿${leadsCsv([leadRow('L1'), leadRow('L2')])}`,
        arabic: leadsCsv([leadRow('L1', 'حملة القاهرة'), leadRow('L2', 'حملة القاهرة', 'lost')]),
        quoted: leadsCsv([leadRow('L1', '"Set, with ""quotes"" and\nnewline"'), leadRow('L2', 'Plain')]),
        blankLines: `${HEAD}\n\n${leadRow('L1')}\n   \n${leadRow('L2')}\n\n`,
      })) {
        const r = await leads(text);
        expect(r.status, name).toBe(200);
        expect(r.json().result.overall.total, name).toBeGreaterThanOrEqual(2);
      }
      const q = (await leads(leadsCsv([leadRow('L1', '"Set, with ""quotes"" and\nnewline"')]))).json().result.adSets[0].adSet;
      expect(q).toBe('Set, with "quotes" and\nnewline'); // quotes and the line break inside the cell were kept
      const ar = (await leads(leadsCsv([leadRow('L1', 'حملة القاهرة')]))).json().result.adSets[0].adSet;
      expect(ar).toBe('حملة القاهرة');
    }, LONG);

    it('OBSERVATION: a file with only old-Mac CR line ends (no LF) is read as ONE line: no rows are found, and the answer says "No leads were supplied" (never invented rows)', async () => {
      const r = await leads(`${HEAD}\r${leadRow('L1')}\r${leadRow('L2')}`);
      expect(r.status).toBe(200);
      expect(r.json().result.overall.total).toBe(0);
      expect(r.json().result.warnings[0]).toMatch(/No leads were supplied/);
      // when a required column is the last one, the same file is refused
      const cut = await leads('id,adSet,receivedAt,outcome\rL1,A,2026-12-01T10:00:00Z,won\rL2,A,2026-12-01T10:00:00Z,lost');
      expect(cut.status).toBe(400);
      expect(cut.json().error.details.join(' ')).toMatch(/missing column/);
    }, LONG);

    it('limits: 20000 rows are read; 20001 are refused; 100000 rows are refused before parsing (body limit 1 MiB)', async () => {
      const ok = await leads(manyLeads(20000));
      expect(ok.status).toBe(200);
      expect(ok.json().result.overall.total).toBe(20000);
      const over = await leads(manyLeads(20001));
      expect(over.status).toBe(400);
      expect(over.json().error.message).toMatch(/more than 20000 rows/);
      const huge = manyLeads(100000);
      expect(Buffer.byteLength(huge)).toBeGreaterThan(1024 * 1024);
      const big = await leads(huge);
      expect(big.status).toBe(413);
      expect(big.json().error.code).toBe('too-large');
      // the bridge is still healthy afterwards
      expect((await get(c.port, '/status')).status).toBe(200);
    }, LONG);

    it('structure refusals: empty text, missing columns, duplicate ids, future dates, a wrong outcome, a header-only file', async () => {
      expect((await leads('   ')).status).toBe(400);
      expect((await leads(5)).status).toBe(400);
      const missing = await leads('id,adSet\nL1,A\n');
      expect(missing.status).toBe(400);
      expect(missing.json().error.details).toEqual(['missing column: receivedAt', 'missing column: outcome']);
      expect((await leads(leadsCsv([leadRow('L1'), leadRow('L1')]))).json().error.message).toMatch(/used twice/);
      expect((await leads(leadsCsv(['L1,A,2099-01-01T00:00:00Z,won,yes,now']))).json().error.message).toMatch(/in the future/);
      expect((await leads(leadsCsv([leadRow('L1', 'A', 'maybe')]))).json().error.message).toMatch(/outcome/);
      const headerOnly = await leads(`${HEAD}\n`);
      expect(headerOnly.status).toBe(200); // an empty file is allowed and says so
      expect(headerOnly.json().result.warnings[0]).toMatch(/No leads were supplied/);
      const extra = await post(c.port, '/analyze/leads', { csv: leadsCsv([leadRow('L1')]), password: 'x' });
      expect(extra.status).toBe(400);
    }, LONG);

    it('formula-injection cells are plain text: never run, never changed, returned only as JSON strings; a formula in id is refused', async () => {
      const cells = ['=HYPERLINK("http://evil.example.test","click")', '+cmd|calc', '@SUM(1+1)', '-2+3'];
      const csv = leadsCsv(cells.map((cell, i) => leadRow(`L${i}`, `"${cell.replaceAll('"', '""')}"`)));
      const r = await leads(csv);
      expect(r.status).toBe(200);
      const names = r.json().result.adSets.map((s: any) => s.adSet).sort();
      expect(names).toEqual([...cells].sort()); // kept as written, as text
      expect(r.headers['content-type']).toMatch(/application\/json/);
      expect(r.headers['x-content-type-options']).toBe('nosniff');
      const inId = await leads(leadsCsv(['=1+1,Set A,2026-12-01T10:00:00Z,won,yes,now']));
      expect(inId.status).toBe(400);
      expect(inId.json().error.reason).toBe('privacy');
    }, LONG);

    it('personal data is refused, marked reason privacy where the privacy guard decided, and never echoed back', async () => {
      const cases: Record<string, { csv: string; secret: RegExp; privacy: boolean }> = {
        'e-mail in the ad set': { csv: leadsCsv([leadRow('L1', 'owner@private.example.test')]), secret: /private\.example/, privacy: true },
        'phone-like text in the ad set': { csv: leadsCsv([leadRow('L1', '"call +20 100 123 4567"')]), secret: /123 4567|1001234567/, privacy: true },
        'phone number as the id': { csv: leadsCsv([leadRow('01001234567')]), secret: /01001234567/, privacy: true },
        'bracketed phone in the ad set': { csv: leadsCsv([leadRow('L1', '"(010) 0123 4567"')]), secret: /0123 4567/, privacy: true },
        'a key in the ad set': { csv: leadsCsv([leadRow('L1', 'sk-abcdefgh12345678')]), secret: /sk-abcdefgh/, privacy: true },
        'name as an extra column': { csv: 'id,adSet,receivedAt,outcome,name\nL1,A,2026-12-01T10:00:00Z,won,Ahmed Hassan\n', secret: /Ahmed|Hassan/, privacy: false },
        'phone as an extra column': { csv: 'id,adSet,receivedAt,outcome,phone\nL1,A,2026-12-01T10:00:00Z,won,0100 123 4567\n', secret: /0100 123|1234567/, privacy: false },
        'e-mail in an answer': { csv: 'id,adSet,receivedAt,outcome,budgetFit,timeline\nL1,A,2026-12-01T10:00:00Z,won,a@b.example,now\n', secret: /a@b\.example/, privacy: false },
      };
      for (const [name, { csv, secret, privacy }] of Object.entries(cases)) {
        const r = await leads(csv);
        expect(r.status, name).toBe(400);
        expect(r.body, name).not.toMatch(secret);
        if (privacy) expect(r.json().error.reason, name).toBe('privacy');
      }
    }, LONG);

    it('nothing was saved by the analyzers: the store has no projects and no audit records', async () => {
      expect((await get(c.port, '/projects')).json().projects).toEqual([]);
      expect((await get(c.port, '/audit')).json().records).toEqual([]);
    }, LONG);
  });

  describe('Ads Manager CSV', () => {
    it('egp export (BOM, CRLF, quoted thousands, WhatsApp and lead rows, a summary line): rows, currency and totals are right', async () => {
      const r = await ads(fixture('egp'));
      expect(r.status).toBe(200);
      const v = r.json().result;
      expect(v).toMatchObject({ type: 'ai-collector-app-performance-view', version: 1, currency: 'EGP' });
      expect(v.rows).toHaveLength(5); // the summary line without a campaign name is skipped
      expect(v.rows[0]).toMatchObject({ campaign: 'Garden Flats - Leads', adset: 'Cairo 25-44 broad', ad: 'Video A', spend: 1250.75, impressions: 48200, reach: 31000, clicks: 640, results: 14, leads: 14, kind: 'lead' });
      expect(v.rows[3]).toMatchObject({ campaign: 'Villa WhatsApp', whatsapp: 22, kind: 'whatsapp' });
      expect(v.totals.spend).toBeCloseTo(5061.25, 6); // equals the export's own summary line
      expect(v.totals.impressions).toBe(177700);
      expect(v.byCampaign.map((x: any) => x.campaign).sort()).toEqual(expect.arrayContaining(['Garden Flats - Leads', 'Villa WhatsApp']));
      for (const row of v.rows) expect(row.suggestion).toMatchObject({ action: 'none', reason: 'noTarget' }); // no target cost was typed: no advice invented
      expect(r.body).not.toMatch(/"live":true/);
    }, LONG);

    it('column-name variants: "Delivery status", "Result indicator", "Meta leads", USD, quotes with commas and doubled quotes, empty cells stay empty (null, not 0)', async () => {
      const v = (await ads(fixture('usd-variant'))).json().result;
      expect(v.currency).toBe('USD');
      expect(v.rows[0]).toMatchObject({ campaign: 'Launch, Phase 1', adset: 'Set "A"', delivery: 'active', type: 'Leads', results: 12, spend: 310.4, leads: 12 });
      expect(v.rows[1].results).toBeNull(); // an empty Results cell is unknown, not zero
      expect(v.rows[1].cpr).toBeNull();
      expect(v.rows[2]).toMatchObject({ campaign: 'Brand awareness', results: 0 });
      // header names are not case sensitive, and only the columns Campaign name, Results, Amount spent, Impressions are required
      const lower = (await ads(fixture('lowercase-mixed'))).json().result;
      expect(lower.rows).toHaveLength(1);
      const shouty = (await ads('CAMPAIGN NAME,RESULTS,AMOUNT SPENT (egp),IMPRESSIONS\nA,1,10,100\n')).json().result;
      expect(shouty.currency).toBe('EGP');
    }, LONG);

    it('REFUSED: Arabic column names are not understood (only the English Ads Manager names are); the answer lists the 4 missing columns', async () => {
      const r = await ads(fixture('arabic-headers'));
      expect(r.status).toBe(400);
      expect(r.json().error).toMatchObject({ code: 'invalid-input', message: 'The export is missing required columns.', details: ['column: campaign', 'column: results', 'column: spend', 'column: impressions'] });
      // Arabic TEXT inside the cells is fine
      const cells = await ads(`${adsHead}\nحملة الحديقة,5,100,2000\n`);
      expect(cells.status).toBe(200);
      expect(cells.json().result.rows[0].campaign).toBe('حملة الحديقة');
    }, LONG);

    it('REFUSED: missing required columns, empty files, both csv and rows, wrong types, unknown fields, a bad target cost', async () => {
      const miss = await ads('Campaign name,Results\nA,1\n');
      expect(miss.status).toBe(400);
      expect(miss.json().error.details).toEqual(['column: spend', 'column: impressions']);
      for (const empty of ['', '   ', `${adsHead}\n`, '\n\n']) {
        const r = await ads(empty);
        expect(r.status, JSON.stringify(empty)).toBe(400);
      }
      expect((await ads(`${adsHead}\n`)).json().error.message).toMatch(/empty/);
      expect((await ads(42)).status).toBe(400);
      expect((await post(c.port, '/analyze/performance', { csv: `${adsHead}\nA,1,1,1\n`, rows: [] })).status).toBe(400);
      expect((await post(c.port, '/analyze/performance', {})).status).toBe(400);
      expect((await ads(`${adsHead}\nA,1,1,1\n`, { extra: 1 })).status).toBe(400);
      for (const bad of [0, -5, '5', null, Infinity]) expect((await ads(`${adsHead}\nA,1,1,1\n`, { targetCost: bad })).status, String(bad)).toBe(400);
      const withTarget = await ads(`${adsHead}\nA,1,100,1000\n`, { targetCost: 50 });
      expect(withTarget.status).toBe(200);
      expect(withTarget.json().result.targetCost).toBe(50);
    }, LONG);

    it('odd cells: text such as N/A or a dash is unknown (null), thousand separators are read, scientific and negative numbers are numbers', async () => {
      const v = (await ads(`${adsHead}\nA,N/A,"2,500.50",1000\nB,-,—,2000\nC,3,1e2,500\n`)).json().result;
      expect(v.rows[0]).toMatchObject({ results: null, spend: 2500.5 });
      expect(v.rows[1]).toMatchObject({ results: null, spend: null });
      expect(v.rows[2]).toMatchObject({ results: 3, spend: 100 });
      expect(v.totals.spend).toBeCloseTo(2600.5, 6);
    }, LONG);

    it('limits: 20000 rows are read; 100000 rows are refused before parsing (body limit 1 MiB); a very long text field is bounded by the body limit', async () => {
      const rows = (n: number) => `${adsHead}\n${Array.from({ length: n }, (_, i) => `C${i % 50},1,10,1000`).join('\n')}\n`;
      const ok = await ads(rows(20000));
      expect(ok.status).toBe(200);
      expect(ok.json().result.rows).toHaveLength(20000);
      expect(ok.json().result.totals.spend).toBe(200000);
      const huge = rows(100000);
      expect(Buffer.byteLength(huge)).toBeGreaterThan(1024 * 1024);
      expect((await ads(huge)).status).toBe(413);
      expect((await ads(`${adsHead}\n${'x'.repeat(1100000)},1,1,1\n`)).status).toBe(413);
      expect((await get(c.port, '/status')).status).toBe(200);
    }, LONG);

    it('formula-injection cells are plain text: never run, returned as JSON strings (the app exports no CSV of imported data)', async () => {
      const r = await ads(fixture('formula-cells'));
      expect(r.status).toBe(200);
      const names = r.json().result.rows.map((x: any) => x.campaign);
      expect(names).toEqual(expect.arrayContaining(['@SUM(1+1)', '=1+1']));
      expect(r.headers['content-type']).toMatch(/application\/json/);
    }, LONG);

    it('OBSERVATION R-A-2: personal data in an Ads Manager text cell is NOT refused by /analyze/performance (it is echoed back to the caller), but it can never be saved', async () => {
      const email = await ads(`${adsHead}\nowner@private.example.test,1,10,1000\n`);
      expect(email.status).toBe(200); // not masked and not refused: the analyzer route has no privacy check for Ads Manager cells
      expect(email.body).toMatch(/owner@private\.example\.test/);
      const phone = await ads(`${adsHead}\ncall 0100 123 4567,1,10,1000\n`);
      expect(phone.status).toBe(200);
      // the store refuses to keep it
      const project = (await post(c.port, '/projects/create', { name: 'CSV privacy project' })).json().project;
      const save = await post(c.port, '/projects/items/save', { projectId: project.id, title: 'Performance', result: email.json().result });
      expect(save.status).toBe(400);
      expect(save.json().error.reason).toBe('privacy');
      expect(save.body).not.toMatch(/private\.example/);
      const savePhone = await post(c.port, '/projects/items/save', { projectId: project.id, title: 'Performance', result: phone.json().result });
      expect(savePhone.status).toBe(400);
      // and a clean export saves fine
      const clean = await ads(fixture('egp'));
      expect((await post(c.port, '/projects/items/save', { projectId: project.id, title: 'Performance', result: clean.json().result })).status).toBe(200);
    }, LONG);
  });
});
