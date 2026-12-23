// Campaign workflow (create -> configure -> review -> request launch -> owner decision -> launch).
//
// HONEST LIMITS
// - The owner types every budget. There is NO default and NO global budget: each campaign
//   has its own daily budget, dates and total spending limit.
// - Money is kept as whole minor units (piastres, cents) so totals never drift.
// - Launch is LOCKED in this build. No ad platform is connected, so "launch" is refused and
//   logged. An owner approval is recorded for one exact version of the settings; any edit
//   after that withdraws it.

export const CAMPAIGN_PLATFORMS = ['meta', 'google-ads', 'tiktok', 'linkedin', 'snapchat'] as const;
export type CampaignPlatform = (typeof CAMPAIGN_PLATFORMS)[number];
export const PLATFORM_NAMES: Record<CampaignPlatform, string> = {
  meta: 'Meta (Facebook and Instagram)', 'google-ads': 'Google Ads', tiktok: 'TikTok Ads', linkedin: 'LinkedIn Ads', snapchat: 'Snapchat Ads',
};

export const CURRENCIES = ['EGP', 'USD', 'SAR', 'AED', 'EUR'] as const;
export type Currency = (typeof CURRENCIES)[number];

export const OBJECTIVES = ['leads', 'traffic', 'awareness', 'sales', 'messages'] as const;
export type CampaignObjective = (typeof OBJECTIVES)[number];

/** draft: editable. in-review: frozen snapshot checked. launch-requested: waiting for the owner.
 *  approved-locked: owner approval recorded, launch still locked. rejected: owner said no (editable). */
export const STAGES = ['draft', 'in-review', 'launch-requested', 'approved-locked', 'rejected'] as const;
export type CampaignStage = (typeof STAGES)[number];

/** A sanity ceiling only, so a typo (an extra zero or three) is caught. Not a default. */
export const MAX_DAILY_MINOR = 100_000_000; // 1,000,000.00 per day
export const MAX_DAYS = 365;

export interface CampaignSettings {
  name: string;
  platform: CampaignPlatform;
  objective: CampaignObjective;
  market: { countries: string[]; cities: string[]; languages: string[] };
  audience: { ageMin: number; ageMax: number; genders: 'all' | 'female' | 'male'; interests: string[]; notes: string };
  budget: { currency: Currency; dailyMinor: number; totalCapMinor: number; startDate: string; endDate: string };
}

export interface CampaignEvent { at: string; by: string; action: string; version: number; detail?: string }

export interface Campaign extends CampaignSettings {
  id: string;
  projectId: string;
  createdAt: string;
  updatedAt: string;
  version: number;
  stage: CampaignStage;
  reviewedVersion?: number;
  approvalId?: string;
  approvedVersion?: number;
  history: CampaignEvent[];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const COUNTRY = /^[A-Z]{2}$/;

export function daysBetween(start: string, end: string): number {
  const a = Date.parse(`${start}T00:00:00Z`);
  const b = Date.parse(`${end}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return NaN;
  return Math.round((b - a) / 86_400_000) + 1; // both days count
}

/** Parses what the owner typed ("1500", "1,500.50") into minor units. Returns NaN when it is not money. */
export function parseMoney(text: string): number {
  const t = String(text ?? '').trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return NaN;
  const [whole, frac = ''] = t.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

export function formatMoney(minor: number, currency: Currency): string {
  if (!Number.isFinite(minor)) return '—';
  const whole = Math.floor(minor / 100).toLocaleString('en-US');
  const frac = String(minor % 100).padStart(2, '0');
  return `${whole}.${frac} ${currency}`;
}

export interface BudgetSummary {
  days: number;
  scheduledMinor: number;   // daily x days, if the campaign ran every day at full budget
  maxSpendMinor: number;    // never above the total limit
  capBinds: boolean;        // the total limit stops spending before the end date
  daysCovered: number;      // full days the total limit pays for
}

export function budgetSummary(b: CampaignSettings['budget']): BudgetSummary {
  const days = daysBetween(b.startDate, b.endDate);
  const scheduled = Number.isFinite(days) && days > 0 ? b.dailyMinor * days : NaN;
  const max = Number.isFinite(scheduled) ? Math.min(scheduled, b.totalCapMinor) : NaN;
  return {
    days,
    scheduledMinor: scheduled,
    maxSpendMinor: max,
    capBinds: Number.isFinite(scheduled) && b.totalCapMinor < scheduled,
    daysCovered: b.dailyMinor > 0 ? Math.floor(b.totalCapMinor / b.dailyMinor) : 0,
  };
}

const int = (n: unknown) => typeof n === 'number' && Number.isInteger(n);

/** Every problem with the settings, in plain words. Empty list means valid. */
export function settingsProblems(s: CampaignSettings, today = new Date().toISOString().slice(0, 10)): string[] {
  const p: string[] = [];
  const name = (s.name ?? '').trim();
  if (name.length < 3 || name.length > 80) p.push('Campaign name must be 3 to 80 characters.');
  if (!(CAMPAIGN_PLATFORMS as readonly string[]).includes(s.platform)) p.push('Choose an advertising platform.');
  if (!(OBJECTIVES as readonly string[]).includes(s.objective)) p.push('Choose a campaign objective.');
  if (!s.market?.countries?.length) p.push('Add at least one target country.');
  else if (s.market.countries.some((c) => !COUNTRY.test(c))) p.push('Countries must be two-letter codes, for example EG.');
  if ((s.market?.cities ?? []).some((c) => c.length > 60)) p.push('A city name is too long.');
  const a = s.audience;
  if (!a || !int(a.ageMin) || !int(a.ageMax) || a.ageMin < 13 || a.ageMax > 65 || a.ageMin > a.ageMax) p.push('Ages must be whole numbers from 13 to 65, youngest first.');
  if (a && !['all', 'female', 'male'].includes(a.genders)) p.push('Choose who to reach.');
  if (a && (a.notes ?? '').length > 500) p.push('Audience notes must be at most 500 characters.');
  const b = s.budget;
  if (!b || !(CURRENCIES as readonly string[]).includes(b.currency)) p.push('Choose a currency.');
  if (!b || !int(b.dailyMinor) || b.dailyMinor <= 0) p.push('Enter a daily budget above zero.');
  else if (b.dailyMinor > MAX_DAILY_MINOR) p.push('The daily budget looks too large. Check for extra zeros.');
  if (!b || !int(b.totalCapMinor) || b.totalCapMinor <= 0) p.push('Enter a total spending limit above zero.');
  else if (int(b.dailyMinor) && b.dailyMinor > 0 && b.totalCapMinor < b.dailyMinor) p.push('The total spending limit must cover at least one day of the daily budget.');
  if (!b || !DATE.test(b.startDate) || !DATE.test(b.endDate)) p.push('Enter a start and end date.');
  else {
    const days = daysBetween(b.startDate, b.endDate);
    if (!Number.isFinite(days) || days < 1) p.push('The end date must be on or after the start date.');
    else if (days > MAX_DAYS) p.push(`A campaign can run at most ${MAX_DAYS} days.`);
    if (b.startDate < today) p.push('The start date is in the past.');
  }
  return p;
}

export interface ReadinessItem { id: string; ok: boolean; en: string; ar: string; blocking: boolean }

/** What stands between this campaign and a real launch. The last item is always a blocker in this build. */
export function readiness(c: Campaign, today?: string): ReadinessItem[] {
  const problems = settingsProblems(c, today);
  return [
    { id: 'settings', ok: problems.length === 0, blocking: true, en: problems.length ? `Settings have ${problems.length} problem(s).` : 'Settings are complete and valid.', ar: problems.length ? `في الإعدادات ${problems.length} مشكلة.` : 'الإعدادات كاملة وصحيحة.' },
    { id: 'reviewed', ok: c.reviewedVersion === c.version, blocking: true, en: 'The current version has been reviewed.', ar: 'تمت مراجعة النسخة الحالية.' },
    { id: 'approved', ok: c.stage === 'approved-locked' && c.approvedVersion === c.version, blocking: true, en: 'The owner approved this exact version.', ar: 'وافق المالك على هذه النسخة بالضبط.' },
    { id: 'platform', ok: false, blocking: true, en: `${PLATFORM_NAMES[c.platform] ?? c.platform} is not connected in this app (live launch is locked).`, ar: 'المنصة غير متصلة في هذا التطبيق (الإطلاق المباشر مقفل).' },
  ];
}

export function emptySettings(): CampaignSettings {
  // Deliberately no budget numbers: the owner types them.
  return {
    name: '', platform: 'meta', objective: 'leads',
    market: { countries: [], cities: [], languages: [] },
    audience: { ageMin: 18, ageMax: 65, genders: 'all', interests: [], notes: '' },
    budget: { currency: 'EGP', dailyMinor: 0, totalCapMinor: 0, startDate: '', endDate: '' },
  };
}

/** Pulls only the settings fields, so stray input cannot set the stage, version or approval. */
export function pickSettings(s: CampaignSettings): CampaignSettings {
  return {
    name: String(s.name ?? '').trim(),
    platform: s.platform,
    objective: s.objective,
    market: {
      countries: (s.market?.countries ?? []).map((c) => String(c).trim().toUpperCase()).filter(Boolean),
      cities: (s.market?.cities ?? []).map((c) => String(c).trim()).filter(Boolean),
      languages: (s.market?.languages ?? []).map((c) => String(c).trim()).filter(Boolean),
    },
    audience: {
      ageMin: Number(s.audience?.ageMin), ageMax: Number(s.audience?.ageMax), genders: s.audience?.genders,
      interests: (s.audience?.interests ?? []).map((c) => String(c).trim()).filter(Boolean), notes: String(s.audience?.notes ?? ''),
    },
    budget: {
      currency: s.budget?.currency, dailyMinor: Number(s.budget?.dailyMinor), totalCapMinor: Number(s.budget?.totalCapMinor),
      startDate: String(s.budget?.startDate ?? ''), endDate: String(s.budget?.endDate ?? ''),
    },
  };
}
