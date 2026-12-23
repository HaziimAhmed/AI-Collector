// Invented bridge answers for UI tests, in the exact shape the bridge sends.
import { vi } from 'vitest';

export const LOCKED = { web: false, spend: false, publish: false, external: false };
export const COMMIT = 'df4e83643104ba922d17cb25cca06c46d02532ac';

export const STATUS = {
  bridgeProtocol: 1, bridge: 'ai-collector-app/bridge (Step 3D)', engineCommit: COMMIT, engineBranch: 'main', approvedStage: 1,
  lockedStages: [2, 3, 4, 5], pageReading: false, contracts: { 'ai-collector-audience-research': 1 }, permissions: LOCKED,
  liveProviders: 0, live: false, agents: 'placeholder only', offers: ['GET /status', 'GET /agents', 'GET /tasks', 'GET /skills', 'POST /validate/:type'],
  readAt: '2026-12-12T00:00:00.000Z', note: 'Engine facts are read once when the bridge starts.',
};
export const AGENTS = {
  roles: {
    intake: { source: 'foundation', agent: 'intake-analyst', runner: true, needs: [], reads: ['brief'], outputType: 'ai-collector-intake', job: 'Restates the brief.' },
    'market-research': { source: 'foundation', agent: 'market-researcher', skill: 'market-and-competitor-research', runner: true, needs: ['intake'], reads: ['brief'], outputType: 'ai-collector-audience-research', job: 'Research.' },
  },
  registryProblems: [], permissions: LOCKED,
};
export const TASKS = { tasks: { 'lead-review': { roles: ['lead-intelligence', 'data-analyst', 'reporting'], order: ['lead-intelligence', 'data-analyst', 'reporting'] } } };
export const SKILLS = { foundationSkills: [{ id: 'advertising-copy', title: 'Advertising copy' }, { id: 'market-and-competitor-research', title: 'Market and competitor research' }], roleSkills: { 'market-research': 'market-and-competitor-research' } };

export const HEADERS = { 'Content-Type': 'application/json', 'x-ai-collector-live': 'false', 'x-ai-collector-stage': '1', 'x-ai-collector-engine': COMMIT, 'x-ai-collector-bridge': '1' };

/** Stubs fetch with a fake bridge. `override` replaces the answer for a path. */
export function fakeBridge(override: Record<string, () => Response | Promise<Response>> = {}) {
  const answers: Record<string, unknown> = { '/status': STATUS, '/agents': AGENTS, '/tasks': TASKS, '/skills': SKILLS };
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    if (override[path]) return override[path]();
    if (path.startsWith('/validate/')) {
      const item = JSON.parse(String(init?.body ?? '{}'));
      const ok = item && typeof item === 'object' && 'product' in item;
      return new Response(JSON.stringify({ type: path.slice(10), engineFunction: 'validateResearchInput', ok, errors: ok ? [] : ['input.product: must be text'], errorCount: ok ? 0 : 1, truncated: false }), { status: 200, headers: HEADERS });
    }
    if (path in answers) return new Response(JSON.stringify(answers[path]), { status: 200, headers: HEADERS });
    return new Response(JSON.stringify({ error: { code: 'not-found', message: 'No such endpoint.' } }), { status: 404, headers: HEADERS });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
