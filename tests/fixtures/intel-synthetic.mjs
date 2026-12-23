// Made-up data for the intel tests. Invented business, invented town, no real
// source: the "links" below are invented addresses that are never opened.

export const NOW = new Date('2026-12-11T12:00:00Z');

export const input = () => ({
  product: 'Zorbit, an invented folding gadget',
  objective: 'Get enquiries (test only)',
  market: 'Small invented gadgets for commuters',
  geography: ['Testville'],
});

export const sources = () => [
  { id: 's-brief', kind: 'owner-brief', title: 'Project brief', publisher: 'Owner', retrievedAt: '2026-12-11T09:00:00Z' },
  { id: 's-web', kind: 'public-web', title: 'Invented commuter survey', publisher: 'Example Publisher', url: 'https://example.test/commuter-survey', retrievedAt: '2026-12-11T10:00:00Z' },
  { id: 's-meta', kind: 'official-meta', title: 'About detailed targeting', publisher: 'Meta', url: 'https://www.facebook.com/business/help/invented-page', retrievedAt: '2026-12-11T10:05:00Z' },
  { id: 's-am', kind: 'ads-manager', title: 'Seen in Ads Manager', publisher: 'Owner', retrievedAt: '2026-12-11T11:00:00Z', seenBy: 'owner', country: 'Testville' },
];

const f = (id, statement, label, extra = {}) => ({
  id, statement, label, confidence: 'medium', why: 'Stated for the test.', wrongIf: 'The test data changes.', sourceIds: [], ...extra,
});

export const rawResearch = () => ({
  marketOverview: {
    summary: 'A small invented market of commuters (test only).',
    findings: [
      f('mo-1', 'The owner sells one product at a stated price.', 'Verified Fact', { sourceIds: ['s-brief'] }),
      f('mo-2', 'Commuters may value foldable items.', 'Research-Based Inference', { sourceIds: ['s-web'] }),
    ],
  },
  segments: [
    f('seg-1', 'Daily commuters who carry small items.', 'Research-Based Inference', { sourceIds: ['s-web'], name: 'Daily commuters' }),
    f('seg-2', 'Gift buyers.', 'Unverified Assumption', { name: 'Gift buyers', confidence: 'low' }),
  ],
  painPoints: [f('pp-1', 'Bulky items are awkward on crowded trains.', 'Research-Based Inference', { sourceIds: ['s-web'], segmentIds: ['seg-1'] })],
  motivations: [f('mo-m1', 'Wanting tidy, light bags.', 'Unverified Assumption', { confidence: 'low', segmentIds: ['seg-1'] })],
  interestsBehaviours: [f('ib-1', 'Reads about travel accessories.', 'Unverified Assumption', { confidence: 'low' })],
  metaTargetingOptions: [
    f('opt-1', 'Interest "Travel accessories" exists in Ads Manager for Testville.', 'Platform-Verified Option',
      { sourceIds: ['s-am'], optionType: 'interest', optionName: 'Travel accessories', status: 'verified', segmentIds: ['seg-1'] }),
    f('opt-2', 'Possible interest around commuting.', 'Unverified Assumption',
      { confidence: 'low', optionType: 'interest', optionName: 'Commuting', status: 'to-verify-in-ads-manager', segmentIds: ['seg-2'] }),
    f('opt-3', 'Location targeting by town is a standard feature.', 'Platform-Verified Option',
      { sourceIds: ['s-meta'], optionType: 'location', optionName: 'Testville', status: 'verified' }),
  ],
  exclusions: [f('ex-1', 'Exclude existing customers once a customer list exists.', 'Unverified Assumption', { confidence: 'low' })],
  sources: sources(),
  testingRecommendations: [{
    id: 't-1', hypothesis: 'Commuters respond better than gift buyers.', test: 'Two ad sets, one segment each, same ad.',
    stopRule: 'Stop an ad set with no result after twice the target cost.', relatedIds: ['seg-1', 'seg-2'],
    label: 'Unverified Assumption', confidence: 'low', requiresOwnerApproval: true,
  }],
  overall: { confidence: 'medium', rationale: 'Mix of sourced and assumed findings.' },
});

export const provider = (raw = rawResearch()) => async () => raw;

export const competitorInput = () => ({
  sources: [
    { id: 'c-lib', kind: 'ad-library', title: 'Invented ad library entry', publisher: 'Meta Ad Library', url: 'https://www.facebook.com/ads/library/?id=invented', retrievedAt: '2026-12-11T10:30:00Z' },
    { id: 'c-web', kind: 'public-web', title: 'Invented shop page', publisher: 'Example Shop', url: 'https://example.test/shop', retrievedAt: '2026-12-11T10:40:00Z' },
  ],
  ownThemes: ['price', 'portability', 'gift idea'],
  competitors: [
    { name: 'Rival One', observations: [
      { id: 'r1-1', statement: 'Ad stresses a low price.', theme: 'Price', label: 'Research-Based Inference', confidence: 'medium', sourceIds: ['c-lib'] },
      { id: 'r1-2', statement: 'Page says free returns.', theme: 'returns', label: 'Verified Fact', confidence: 'high', sourceIds: ['c-web'] },
    ] },
    { name: 'Rival Two', observations: [
      { id: 'r2-1', statement: 'Ad stresses a low price too.', theme: 'price', label: 'Research-Based Inference', confidence: 'medium', sourceIds: ['c-lib'] },
    ] },
    { name: 'Rival Three', observations: [
      { id: 'r3-1', statement: 'Probably targets students.', theme: 'students', label: 'Unverified Assumption', confidence: 'low', sourceIds: [] },
    ] },
  ],
});

// Invented leads: opaque ids only. `good` of `total` are qualified, the rest are not.
export function makeLeads(adSet, total, good, prefix = adSet.replace(/\W/g, '').slice(0, 8)) {
  return Array.from({ length: total }, (_, i) => ({
    id: `${prefix}-${i + 1}`, adSet, receivedAt: '2026-12-01T09:00:00Z',
    answers: { budgetFit: i < good ? 'yes' : 'no', timeline: i < good ? 'now' : 'unknown' },
    outcome: i < good ? 'qualified' : 'unqualified',
  }));
}

export const adRow = (adset, spend, results, extra = {}) => ({
  campaign: 'SYNTHETIC Campaign', adset, ad: 'Ad', delivery: 'active', type: 'lead', kind: 'lead',
  results, spend, impressions: 10000, reach: 5000, clicks: 200, whatsapp: null, leads: results, start: '2026-12-01', end: '2026-12-10', ...extra,
});
