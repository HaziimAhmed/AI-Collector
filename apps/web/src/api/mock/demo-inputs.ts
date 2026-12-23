// INVENTED DEMO INPUTS. Everything here is made up for the demo: a fictional
// course, fictional competitors and generated anonymous lead records. No real
// business, customer or campaign data. Links point to example.com / example.org.
//
// These are INPUTS only. The engine turns them into results with its own code:
// scripts/generate-engine-samples.mjs runs the engine on them and saves the
// results in src/api/engine-samples/. Do not compute results here.
//
// This file has no value imports, so Node can load it directly (type stripping).

import type { AdRow, DailyPoint, LeadRecord, ResearchInput, Source, UserAccess } from '../types';

export const DEMO_NOW = '2026-12-10T09:00:00Z';
export const CURRENCY = 'EGP';
export const TARGET_COST = 60;

export const DEMO_INPUT: ResearchInput = {
  product: 'Sample online photography course (fictional)',
  objective: 'Collect course enquiries (leads)',
  market: 'Beginner and hobby photographers who learn online',
  geography: ['Egypt', 'Saudi Arabia'],
  context: 'Simulated brief for the interface demo. Taught in Arabic and English.',
};

export const SOURCES: Source[] = [
  { id: 'src-brief', kind: 'owner-brief', title: 'Project brief (simulated)', publisher: 'Owner', retrievedAt: '2026-12-01T10:00:00Z' },
  { id: 'src-web-1', kind: 'public-web', title: 'Sample article: learning photography online', publisher: 'Example Publisher', url: 'https://example.com/learning-photography-online', retrievedAt: '2026-12-02T08:30:00Z' },
  { id: 'src-web-2', kind: 'public-web', title: 'Sample forum thread: product photos for small shops', publisher: 'Example Forum', url: 'https://example.com/forum/product-photos', retrievedAt: '2026-12-02T09:10:00Z' },
  { id: 'src-lib-1', kind: 'ad-library', title: 'Sample Ad Library search: photography courses', publisher: 'Example Ad Library (simulated)', url: 'https://example.org/ad-library/photography-courses', retrievedAt: '2026-12-03T11:00:00Z' },
];

type Label = 'Verified Fact' | 'Research-Based Inference' | 'Unverified Assumption' | 'Platform-Verified Option';
const f = (id: string, statement: string, label: Label, confidence: 'low' | 'medium' | 'high', sourceIds: string[], why: string, wrongIf: string) =>
  ({ id, statement, label, confidence, sourceIds, why, wrongIf });

/**
 * What a placeholder research agent "returns" for the demo brief: fixed,
 * invented findings. The engine checks them, downgrades unsupported labels and
 * rejects unsupported numbers (mo-4 and mt-x are here to show that).
 */
export const RAW_RESEARCH = {
  marketOverview: {
    summary: 'Simulated overview: people who want better photos learn from short videos and forums, and compare courses on price, language and feedback from a teacher.',
    findings: [
      f('mo-1', 'The course is sold online only and taught in Arabic and English.', 'Verified Fact', 'high', ['src-brief'], 'Stated in the owner brief.', 'The brief changes.'),
      f('mo-2', 'The owner brief states a launch price of 1,500 EGP.', 'Verified Fact', 'high', ['src-brief'], 'Stated in the owner brief.', 'The price changes before launch.'),
      f('mo-3', 'Learners compare online courses mainly on teacher feedback and language.', 'Research-Based Inference', 'medium', ['src-web-1'], 'Repeated in the sample article.', 'Price turns out to be the main factor.'),
      f('mo-4', 'Most buyers decide within a week of first seeing an ad.', 'Research-Based Inference', 'low', ['src-brief'], 'General knowledge, not proven.', 'Lead dates show a longer cycle.'),
    ],
  },
  segments: [
    { ...f('seg-1', 'Hobbyists moving from phone photos to a first camera.', 'Research-Based Inference', 'medium', ['src-web-1'], 'The sample article describes this path.', 'Most enquiries come from people without a camera.'), name: 'Hobbyists upgrading' },
    { ...f('seg-2', 'Small online sellers who need clean product photos.', 'Research-Based Inference', 'medium', ['src-web-2'], 'The sample forum thread shows the need.', 'Sellers prefer to hire a photographer.'), name: 'Online sellers' },
    { ...f('seg-3', 'Parents who want better photos of family events.', 'Unverified Assumption', 'low', [], 'A plausible group; no source yet.', 'Few enquiries come from this group.'), name: 'Family memories' },
  ],
  painPoints: [
    { ...f('pp-1', 'Product photos look dull and reduce trust in a small shop.', 'Research-Based Inference', 'medium', ['src-web-2'], 'Repeated in the sample thread.', 'Sellers say photos are not a problem.'), segmentIds: ['seg-2'] },
    { ...f('pp-2', 'Camera settings feel too technical to learn alone.', 'Research-Based Inference', 'medium', ['src-web-1'], 'Common theme in the sample article.', 'Learners ask mainly about editing.'), segmentIds: ['seg-1'] },
  ],
  motivations: [
    { ...f('mt-1', 'Wanting feedback from a real teacher, not only videos.', 'Research-Based Inference', 'medium', ['src-web-1'], 'Named as a reason to pay.', 'Self-paced courses sell as well.'), segmentIds: ['seg-1', 'seg-3'] },
    { ...f('mt-2', 'Selling more by showing products clearly.', 'Unverified Assumption', 'low', [], 'Reasoning, not proven.', 'Sellers do not link photos to sales.'), segmentIds: ['seg-2'] },
    { ...f('mt-x', 'About 70% of learners quit free tutorials within a month.', 'Research-Based Inference', 'medium', ['src-brief'], 'Placeholder claim with a number and no public source.', 'A source shows otherwise.'), segmentIds: ['seg-1'] },
  ],
  interestsBehaviours: [
    { ...f('ib-1', 'Follows photography tutorials on social video.', 'Unverified Assumption', 'low', [], 'Plausible, unsourced.', 'Tutorial viewers rarely buy courses.'), segmentIds: ['seg-1'] },
  ],
  metaTargetingOptions: [
    { ...f('opt-1', 'Interest: Photography', 'Unverified Assumption', 'medium', [], 'A common interest name; it must be found in Ads Manager for the target country.', 'Ads Manager does not show it for Egypt or Saudi Arabia.'), optionType: 'interest', optionName: 'Photography', status: 'to-verify-in-ads-manager', segmentIds: ['seg-1'] },
    { ...f('opt-2', 'Interest: Digital cameras', 'Unverified Assumption', 'low', [], 'May match people who already own a camera.', 'The option does not exist or reaches mostly professionals.'), optionType: 'interest', optionName: 'Digital cameras', status: 'to-verify-in-ads-manager', segmentIds: ['seg-1'] },
    { ...f('opt-3', 'Behavior: Small business owners', 'Unverified Assumption', 'low', [], 'Sellers who shoot their own product photos.', 'The behavior is not offered in these countries.'), optionType: 'behavior', optionName: 'Small business owners', status: 'to-verify-in-ads-manager', segmentIds: ['seg-2'] },
    { ...f('opt-4', 'Interest: Online shopping', 'Unverified Assumption', 'low', [], 'Broad; only useful combined with seller signals.', 'It reaches buyers rather than sellers.'), optionType: 'interest', optionName: 'Online shopping', status: 'to-verify-in-ads-manager', segmentIds: ['seg-2'] },
    { ...f('opt-5', 'Location: Egypt and Saudi Arabia', 'Unverified Assumption', 'medium', [], 'Taken from the brief; location settings still need a check in Ads Manager.', 'The owner wants other cities or regions.'), optionType: 'location', optionName: 'Egypt, Saudi Arabia', status: 'to-verify-in-ads-manager' },
    { ...f('opt-6', 'Language: Arabic', 'Unverified Assumption', 'medium', [], 'The course is taught in Arabic and English.', 'Language targeting excludes people with an English interface.'), optionType: 'language', optionName: 'Arabic', status: 'to-verify-in-ads-manager' },
  ],
  exclusions: [
    f('ex-1', 'Exclude people who already enquired in the last 30 days.', 'Unverified Assumption', 'medium', [], 'Avoids paying twice for the same person.', 'The custom audience is too small to use.'),
  ],
  sources: SOURCES,
  testingRecommendations: [
    { id: 'tr-1', hypothesis: 'Online sellers give more qualified enquiries than hobbyists.', test: 'Two ad sets, same ad and offer, audience is the only difference.', stopRule: 'Stop an ad set with no result after spending 120 EGP (twice the target cost).', relatedIds: ['seg-1', 'seg-2'], label: 'Unverified Assumption', confidence: 'low', requiresOwnerApproval: true },
    { id: 'tr-2', hypothesis: 'An Arabic-first ad gets cheaper enquiries than a bilingual one.', test: 'Same audience, two ad versions.', stopRule: 'Stop the weaker version after both reach the minimum spend.', relatedIds: ['opt-6'], label: 'Unverified Assumption', confidence: 'low', requiresOwnerApproval: true },
  ],
  overall: { confidence: 'low', rationale: 'Most findings have one sample source and much is unverified; every Meta option still needs a check in Ads Manager.' },
};

/** Invented competitor observations, as an owner would collect them from the Ad Library. */
export const COMPETITOR_INPUT = {
  sources: SOURCES.filter((s) => s.id !== 'src-web-2'),
  ownThemes: ['price', 'one-to-one feedback', 'arabic-first teaching'],
  competitors: [
    { name: 'Competitor A (fictional)', observations: [
      { id: 'ca-1', statement: 'Ads promise a certificate at the end of the course.', theme: 'certificate', label: 'Research-Based Inference', confidence: 'medium', sourceIds: ['src-lib-1'] },
      { id: 'ca-2', statement: 'Ads lead with a low entry price.', theme: 'price', label: 'Research-Based Inference', confidence: 'medium', sourceIds: ['src-lib-1'] },
    ] },
    { name: 'Competitor B (fictional)', observations: [
      { id: 'cb-1', statement: 'Ads show a private learner community.', theme: 'community', label: 'Research-Based Inference', confidence: 'medium', sourceIds: ['src-lib-1'] },
      { id: 'cb-2', statement: 'Ads also lead with price.', theme: 'price', label: 'Research-Based Inference', confidence: 'low', sourceIds: ['src-lib-1'] },
      { id: 'cb-3', statement: 'Probably targets professionals as well.', theme: 'professional', label: 'Research-Based Inference', confidence: 'low', sourceIds: [] },
      { id: 'cb-x', statement: 'Runs about 40 new ads every month.', theme: 'volume', label: 'Research-Based Inference', confidence: 'medium', sourceIds: [] },
    ] },
    { name: 'Competitor C (fictional)', observations: [
      { id: 'cc-1', statement: 'Says it is "for complete beginners".', theme: 'beginner-friendly', label: 'Research-Based Inference', confidence: 'low', sourceIds: ['src-brief'] },
    ] },
  ],
};

// Deterministic pseudo-random numbers, so every reload shows the same demo.
function prng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const AD_SETS = ['Hobbyists upgrading', 'Online sellers', 'Family memories', 'Broad (comparison)'];
const QUALITY: Record<string, number> = { 'Hobbyists upgrading': 0.42, 'Online sellers': 0.58, 'Family memories': 0.22, 'Broad (comparison)': 0.33 };
const VOLUME: Record<string, number> = { 'Hobbyists upgrading': 74, 'Online sellers': 66, 'Family memories': 28, 'Broad (comparison)': 58 };

/** Invented anonymous lead records (opaque ids only, no personal data). */
export function generateLeads(): LeadRecord[] {
  const rand = prng(20261210);
  const leads: LeadRecord[] = [];
  const pick = <T,>(list: T[]) => list[Math.floor(rand() * list.length)];
  let n = 0;
  for (const adSet of AD_SETS) {
    for (let i = 0; i < VOLUME[adSet]; i += 1) {
      n += 1;
      const r = rand();
      const outcome = r < 0.1 ? 'pending' : r < 0.17 ? 'no-answer' : rand() < QUALITY[adSet] ? (rand() < 0.25 ? 'won' : 'qualified') : (rand() < 0.5 ? 'unqualified' : 'lost');
      const day = 1 + Math.floor(rand() * 28);
      leads.push({
        id: `L-${String(n).padStart(4, '0')}`,
        adSet,
        receivedAt: `2026-11-${String(day).padStart(2, '0')}T12:00:00Z`,
        answers: { budgetFit: pick(['yes', 'yes', 'partly', 'no', 'unknown'] as const), timeline: pick(['now', 'soon', 'soon', 'later', 'unknown'] as const) },
        outcome,
      });
    }
  }
  return leads;
}

export function generateDaily(rangeDays: number): DailyPoint[] {
  const rand = prng(77 + rangeDays);
  const end = Date.parse('2026-12-09T00:00:00Z');
  return Array.from({ length: rangeDays }, (_, i) => {
    const date = new Date(end - (rangeDays - 1 - i) * 86400000).toISOString().slice(0, 10);
    const ramp = 0.75 + (i / rangeDays) * 0.5;
    const spend = Math.round((420 + rand() * 220) * ramp);
    const impressions = Math.round(spend * (38 + rand() * 10));
    const clicks = Math.round(impressions * (0.011 + rand() * 0.006));
    const results = Math.max(0, Math.round(spend / (52 + rand() * 30)));
    return { date, spend, results, impressions, clicks };
  });
}

/** Split the period's totals over the ad sets with fixed shares (simulated export rows). */
export function generateAdRows(daily: DailyPoint[]): AdRow[] {
  const total = daily.reduce((a, d) => ({ spend: a.spend + d.spend, results: a.results + d.results, impressions: a.impressions + d.impressions, clicks: a.clicks + d.clicks }), { spend: 0, results: 0, impressions: 0, clicks: 0 });
  const shares: Record<string, { spend: number; results: number; ctr: number; freq: number }> = {
    'Hobbyists upgrading': { spend: 0.3, results: 0.36, ctr: 1.5, freq: 1.9 },
    'Online sellers': { spend: 0.27, results: 0.33, ctr: 1.3, freq: 2.2 },
    'Family memories': { spend: 0.18, results: 0.06, ctr: 0.7, freq: 3.4 },
    'Broad (comparison)': { spend: 0.25, results: 0.25, ctr: 1.1, freq: 1.6 },
  };
  return AD_SETS.map((adset) => {
    const s = shares[adset];
    const spend = Math.round(total.spend * s.spend);
    const impressions = Math.round(total.impressions * s.spend);
    return {
      campaign: 'Course launch (simulated)', adset, spend,
      results: Math.round(total.results * s.results),
      impressions,
      clicks: Math.round((impressions * s.ctr) / 100),
      reach: Math.round(impressions / s.freq),
    };
  });
}

export const USERS: UserAccess[] = [
  { id: 'u-owner', displayName: 'Project owner (you)', role: 'owner', canApprove: true },
  { id: 'u-viewer', displayName: 'Sample viewer', role: 'viewer', canApprove: false },
];

/** The demo history: which engine parts each saved run used. */
export const DEMO_RUNS = [
  { id: 'run-004', title: 'Audience plan: sample photography course', task: 'audience-plan', createdAt: '2026-12-10T09:40:00Z', decision: 'ready-for-owner-review', parts: ['research', 'plan', 'competitors', 'leadQuality', 'recommendations'], errors: [] },
  { id: 'run-003', title: 'Lead review: November (simulated)', task: 'lead-review', createdAt: '2026-12-10T09:30:00Z', decision: 'owner-review', parts: ['leadQuality', 'recommendations'], errors: [] },
  { id: 'run-002', title: 'Performance report: week 48 (simulated)', task: 'performance-report', createdAt: '2026-12-10T09:20:00Z', decision: 'owner-review', parts: ['recommendations'], errors: [] },
  { id: 'run-001', title: 'Audience plan: first draft (simulated)', task: 'audience-plan', createdAt: '2026-12-10T09:10:00Z', decision: 'blocked', parts: ['research'], errors: [{ stage: 'competitors', message: 'skipped: no competitor observations were supplied' }] },
] as const;
