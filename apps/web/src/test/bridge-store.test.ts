// The owner's local project store behind the bridge (engine src/store/store.mjs).
// Each test bridge uses its own temporary data folder (bridge-helpers), never the owner's.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SAMPLES } from '@/api/engine-samples';
import { call, engineSnapshot, startHarness, type Reply } from './bridge-helpers';
import { enginePresent, needEngine } from './engine-presence';

describe('bridge: the local project store', () => {
  let port = 0;
  let stop = () => {};
  let before: ReturnType<typeof engineSnapshot> | null = null;
  const replies: Reply[] = [];
  const get = async (path: string) => { const r = await call(port, { path }); replies.push(r); return r; };
  const post = async (path: string, value: unknown) => {
    const r = await call(port, { method: 'POST', path, body: JSON.stringify(value), headers: { 'Content-Type': 'application/json' } });
    replies.push(r);
    return r;
  };

  beforeAll(async () => {
    if (!enginePresent) return;
    before = engineSnapshot();
    const h = await startHarness({ ANTHROPIC_API_KEY: 'sk-ant-FAKE-must-not-leak' });
    port = h.port;
    stop = () => h.child.kill();
  }, 30000);
  afterAll(() => stop());

  it('starts open, empty and healthy, and never shows a folder path', async (ctx) => {
    needEngine(ctx);
    const s = (await get('/store/status')).json();
    expect(s).toMatchObject({ available: true, file: 'collector.db', integrity: true, audit: { ok: true, rows: 0 }, projects: 0 });
    expect(JSON.stringify(s)).not.toMatch(/[A-Za-z]:\\\\|\/tmp|aic-store/);
    expect((await get('/projects')).json()).toEqual({ projects: [] });
  });

  it('projects are separate; saved engine results come back only in their own project', async (ctx) => {
    needEngine(ctx);
    const a = (await post('/projects/create', { name: 'Invented project A' })).json().project;
    const b = (await post('/projects/create', { name: 'Invented project B' })).json().project;
    expect(a.name).toBe('Invented project A');
    const saved = await post('/projects/items/save', { projectId: a.id, title: 'Invented lead review', result: SAMPLES.leadQuality.data });
    expect(saved.status).toBe(200);
    const items = (await post('/projects/items', { projectId: a.id })).json().items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: 'Invented lead review', type: 'ai-collector-lead-quality', result: SAMPLES.leadQuality.data });
    expect((await post('/projects/items', { projectId: b.id })).json().items).toEqual([]);
    expect((await get('/projects')).json().projects.map((p: { name: string }) => p.name)).toEqual(['Invented project A', 'Invented project B']);
  });

  it('refuses unknown formats, live results, personal data, unknown projects and unknown fields', async (ctx) => {
    needEngine(ctx);
    const p = (await post('/projects/create', { name: 'Invented refusals' })).json().project;
    expect((await post('/projects/items/save', { projectId: p.id, title: 'x', result: { type: 'something-else', version: 1 } })).status).toBe(400);
    expect((await post('/projects/items/save', { projectId: p.id, title: 'x', result: { ...SAMPLES.leadQuality.data, version: 99 } })).status).toBe(400);
    expect((await post('/projects/items/save', { projectId: p.id, title: 'x', result: { ...SAMPLES.leadQuality.data, live: true } })).status).toBe(400);
    const personal = await post('/projects/items/save', { projectId: p.id, title: 'x', result: { ...SAMPLES.leadQuality.data, warnings: ['call person@example.com'] } });
    expect(personal.status).toBe(400);
    expect(personal.body).not.toContain('person@example.com');
    expect((await post('/projects/create', { name: 'Call 01001234567' })).status).toBe(400);
    expect((await post('/projects/items', { projectId: '00000000-0000-0000-0000-000000000000' })).status).toBe(400);
    expect((await post('/projects/items', { projectId: 'not-an-id' })).status).toBe(400);
    expect((await post('/projects/create', { name: 'x', extra: 1 })).status).toBe(400);
    expect((await post('/projects/items', { projectId: p.id })).json().items).toEqual([]);
  });

  it('records the owner\'s decisions without the approved text, and lists them per project', async (ctx) => {
    needEngine(ctx);
    const p = (await post('/projects/create', { name: 'Invented approvals' })).json().project;
    const r = await post('/approvals/record', { projectId: p.id, action: 'recommendation.stop', text: 'STOP Invented set: noResults', decision: 'approve' });
    expect(r.json()).toMatchObject({ approval: { decision: 'approve' }, note: expect.stringContaining('Recorded only') });
    expect((await post('/approvals/record', { projectId: p.id, action: 'Bad Action!', text: 'x', decision: 'approve' })).status).toBe(400);
    expect((await post('/approvals/record', { projectId: p.id, action: 'recommendation.stop', text: 'x', decision: 'maybe' })).status).toBe(400);
    const list = (await post('/approvals/list', { projectId: p.id })).json().approvals;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ action: 'recommendation.stop', decision: 'approve', usedAt: null });
    expect(JSON.stringify(list)).not.toContain('STOP Invented set');
  });

  it('the audit log records every write, its chain verifies, and a backup goes to the data folder', async (ctx) => {
    needEngine(ctx);
    const backup = (await post('/store/backup', {})).json().backup;
    expect(backup.file).toMatch(/^collector-.*\.db$/);
    expect(backup.folder).toBe('AI-Collector-data/backups');
    const audit = (await get('/audit')).json();
    expect(audit.chain.ok).toBe(true);
    const actions = audit.records.map((r: { action: string }) => r.action);
    expect(actions).toContain('project.create');
    expect(actions).toContain('item.save');
    expect(actions).toContain('approval.approve');
    expect(actions[0]).toBe('store.backup');
    expect(audit.records.every((r: { hash: string }) => /^[0-9a-f]{64}$/.test(r.hash))).toBe(true);
  });

  it('the gate still applies: wrong origin, missing header, wrong method, query strings', async (ctx) => {
    needEngine(ctx);
    expect((await call(port, { path: '/projects', headers: { Origin: 'http://evil.test' } })).status).toBe(403);
    expect((await call(port, { path: '/projects', headers: { 'X-AI-Collector-Client': undefined } })).status).toBe(403);
    expect((await call(port, { method: 'POST', path: '/projects' })).status).toBe(405);
    expect((await call(port, { method: 'GET', path: '/projects/create' })).status).toBe(405);
    expect((await call(port, { path: '/projects?all=1' })).status).toBe(400);
  });

  it('no answer leaks a secret or claims live; the engine repository is unchanged', (ctx) => {
    needEngine(ctx);
    for (const r of replies) {
      expect(r.body).not.toContain('sk-ant-FAKE');
      expect(r.body).not.toMatch(/"live":\s*true/);
      expect(r.headers['x-ai-collector-live']).toBe('false');
    }
    expect(engineSnapshot()).toEqual(before);
  });
});
