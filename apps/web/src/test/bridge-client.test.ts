// Step 3c: the app's bridge client. Header, timeouts, errors and strict answer checks.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bridgeUrl, createBridgeClient, DEFAULT_BRIDGE_URL } from '@/api/bridge/bridgeClient';
import { EngineApi } from '@/api/bridge/engineApi';
import { AGENTS, HEADERS, STATUS, fakeBridge } from './bridge-fixtures';

afterEach(() => vi.unstubAllGlobals());
const json = (body: unknown, headers: Record<string, string> = HEADERS, status = 200) => () => new Response(JSON.stringify(body), { status, headers });

describe('bridge client', () => {
  it('sends the client header, no credentials, and reads the engine facts from the headers', async () => {
    const f = fakeBridge();
    const r = await createBridgeClient('http://127.0.0.1:8787').getStatus();
    expect(r.data.approvedStage).toBe(1);
    expect(r).toMatchObject({ engineCommit: STATUS.engineCommit, approvedStage: 1, live: false });
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:8787/status');
    expect(init).toMatchObject({ method: 'GET', credentials: 'omit', headers: { 'X-AI-Collector-Client': 'app' } });
    expect(JSON.stringify(init.headers)).not.toMatch(/authorization|cookie|key|token/i);
  });

  it('posts JSON to /validate/:type and refuses an unknown type without a request', async () => {
    const f = fakeBridge();
    const c = createBridgeClient('http://127.0.0.1:8787');
    const r = await c.validate('research-input', { product: 'x' });
    expect(r.data.ok).toBe(true);
    const [, init] = f.mock.calls[0] as [string, RequestInit];
    expect(init).toMatchObject({ method: 'POST', headers: { 'X-AI-Collector-Client': 'app', 'Content-Type': 'application/json' } });
    await expect(c.validate('report' as never, {})).rejects.toMatchObject({ code: 'not-found' });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('a bridge that is not running is "not connected"; a slow one times out', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('refused'); }));
    await expect(createBridgeClient('http://127.0.0.1:8787').getStatus()).rejects.toMatchObject({ code: 'not-connected', message: expect.stringContaining('npm run bridge') });
    vi.stubGlobal('fetch', vi.fn((_u: string, init: RequestInit) => new Promise((_ok, fail) => init.signal!.addEventListener('abort', () => fail(new DOMException('aborted', 'AbortError'))))));
    await expect(createBridgeClient('http://127.0.0.1:8787', undefined, 50).getStatus()).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('turns bridge refusals into clear errors', async () => {
    const c = createBridgeClient('http://127.0.0.1:8787');
    fakeBridge({ '/status': json({ error: { code: 'forbidden', message: 'Only the AI-Collector app on this computer may call the bridge.' } }, HEADERS, 403) });
    await expect(c.getStatus()).rejects.toMatchObject({ code: 'not-connected', message: expect.stringContaining('refused') });
    fakeBridge({ '/validate/lead-input': json({ error: { code: 'too-large', message: 'too big' } }, HEADERS, 413) });
    await expect(c.validate('lead-input', {})).rejects.toMatchObject({ code: 'invalid-input' });
    fakeBridge({ '/agents': json({ error: { code: 'busy', message: 'busy' } }, HEADERS, 429) });
    await expect(c.getAgents()).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('refuses any answer that claims live, unlocks a permission or has an unexpected shape', async () => {
    const c = createBridgeClient('http://127.0.0.1:8787');
    const bad: [string, unknown, Record<string, string>?][] = [
      ['/status', { ...STATUS, live: true }],
      ['/status', { ...STATUS, liveProviders: 1 }],
      ['/status', { ...STATUS, bridgeProtocol: 2 }],
      ['/status', { ...STATUS, permissions: { ...STATUS.permissions, spend: true } }],
      ['/status', STATUS, { ...HEADERS, 'x-ai-collector-live': 'true' }],
      ['/status', STATUS, { 'Content-Type': 'application/json' }],
      ['/agents', { ...AGENTS, roles: [] }],
      ['/agents', { ...AGENTS, permissions: { ...AGENTS.permissions, web: true } }],
      ['/tasks', { tasks: { x: { roles: 'a', order: [] } } }],
      ['/skills', { foundationSkills: [{ id: 1 }], roleSkills: {} }],
    ];
    for (const [path, body, headers] of bad) {
      fakeBridge({ [path]: json(body, headers) });
      const call = path === '/status' ? c.getStatus() : path === '/agents' ? c.getAgents() : path === '/tasks' ? c.getTasks() : c.getSkills();
      await expect(call, `${path} ${JSON.stringify(body).slice(0, 60)}`).rejects.toMatchObject({ code: 'version-mismatch' });
    }
  });

  it('accepts only a bridge address on this computer', () => {
    expect(bridgeUrl('http://localhost:8787')).toBe('http://localhost:8787');
    expect(bridgeUrl('http://127.0.0.1:8787/')).toBe('http://127.0.0.1:8787');
    for (const u of [undefined, '', 'http://example.com', 'https://127.0.0.1:8787', 'http://10.0.0.5:8787', 'http://localhost.evil.test']) expect(bridgeUrl(u)).toBe(DEFAULT_BRIDGE_URL);
  });

  it('engine mode reads the system status from the bridge and labels it a placeholder, never live', async () => {
    fakeBridge();
    const r = await new EngineApi('http://127.0.0.1:8787').getSystemStatus();
    expect(r.data).toEqual({ mode: 'http', engineConnected: true, approvedStage: 1, lockedStages: [2, 3, 4, 5], permissions: STATUS.permissions, liveProviders: 0 });
    expect(r).toMatchObject({ kind: 'engine-placeholder', simulated: true, source: 'engine' });
    expect(r.meta.live).toBe(false);
  });
});
