// Labelled MOCK adapters: they return fixed sample data for every capability and
// never touch a network. For app screens and tests. Every reply says it is mock.

const SAMPLES = {
  'sheets-read': { range: 'Leads!A1:C3', values: [['Name', 'Source', 'Status'], ['Sample Lead One', 'Form', 'New'], ['Sample Lead Two', 'Ad', 'Contacted']] },
  'drive-list-files': { files: [{ id: 'mock-file-1', name: 'Sample Leads Sheet' }, { id: 'mock-file-2', name: 'Sample Brief' }] },
  'gmail-read-messages': { messages: [{ id: 'mock-msg-1', snippet: 'Sample message' }] },
  'analytics-report': { rows: [{ dimension: 'organic', sessions: 120 }, { dimension: 'paid', sessions: 80 }] },
  'search-console-query': { rows: [{ keys: ['sample query'], clicks: 12, impressions: 340 }] },
  'ads-account-list': { data: [{ id: 'act_MOCK0001', name: 'Sample Ad Account' }] },
  'ads-insights-read': { data: [{ impressions: '1000', clicks: '25', spend: '0.00', note: 'sample numbers only' }] },
  'page-insights-read': { data: [{ name: 'page_impressions', values: [{ value: 500 }] }] },
  'data-query': { data: [{ date: '2026-01-01', clicks: 10, impressions: 400 }] },
  'designs-list': { items: [{ id: 'MOCKDESIGN1', title: 'Sample Poster' }] },
  'design-read': { design: { id: 'MOCKDESIGN1', title: 'Sample Poster' } },
  'design-export': { job: { id: 'mock-export-1', status: 'success' } },
  autofill: { job: { id: 'mock-autofill-1', status: 'success' } },
  'brands-list': { data: [{ id: 1, label: 'Sample Brand' }] },
  'scheduled-posts-read': { data: [{ id: 'mock-post-1', text: 'Sample scheduled post' }] },
  'schedule-post': { data: { id: 'mock-post-2', note: 'nothing was scheduled' } },
  'user-info': { data: { user: { display_name: 'Sample Creator' } } },
  'video-list': { data: { videos: [{ id: 'mock-video-1', view_count: 1000 }] } },
  'video-publish': { data: { publish_id: 'mock-publish-1', note: 'nothing was published' } },
  'send-message': { messages: [{ id: 'mock-wamid-1', note: 'nothing was sent' }] },
  'templates-read': { data: [{ name: 'sample_template', status: 'APPROVED' }] },
  'inbound-webhook': { received: [] },
};

export function createMockAdapter(definition) {
  return Object.freeze({
    id: definition.id,
    kind: 'mock',
    label: 'MOCK DATA - not a real connection',
    capabilities: definition.capabilities.map((c) => c.id),
    async call(capabilityId, request = {}) {
      const known = definition.capabilities.find((c) => c.id === capabilityId);
      if (!known) throw new TypeError(`The mock adapter for ${definition.id} has no capability ${capabilityId}.`);
      return { mock: true, label: 'MOCK DATA - not a real connection', service: definition.id, capability: capabilityId, data: structuredClone(SAMPLES[capabilityId] ?? { items: [] }), echoedParams: request.params ?? {} };
    },
  });
}

export function createMockAdapters(definitions) {
  const out = {};
  for (const def of Object.values(definitions)) out[def.id] = createMockAdapter(def);
  return out;
}
