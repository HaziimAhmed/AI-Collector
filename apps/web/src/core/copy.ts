// The copy compliance check (the "copy-compliance" skill). Drafting lives in
// creative.ts. The check runs fully in the browser. It fills two known engine
// gaps: sensitive-trait checks were English-only, and figures written in words
// slipped past the number check.

import { personalDataProblems } from './validation';

export type Severity = 'block' | 'warn' | 'info';
export interface CopyIssue { rule: string; severity: Severity; message: string; match?: string }

const TRAITS: { group: string; en: RegExp; ar: RegExp }[] = [
  { group: 'health', en: /\b(diabet\w*|depress\w*|anxiety|cancer|obes\w*|pregnan\w*|disabilit\w*|disabled|illness|addict\w*|hiv)\b/i, ar: /(سكري|السكر|اكتئاب|قلق مرضي|سرطان|سمنة|حامل|حمل|إعاقة|معاق|مرض|مدمن|إدمان)/ },
  { group: 'religion', en: /\b(muslim|christian|jewish|hindu|atheist|religio\w*)\b/i, ar: /(مسلم|مسيحي|يهودي|ملحد|ديانة|دينك)/ },
  { group: 'ethnicity', en: /\b(race|ethnic\w*|black people|white people)\b/i, ar: /(عرق|عرقي|أصلك|بشرتك)/ },
  { group: 'sexual orientation', en: /\b(gay|lesbian|bisexual|transgender|sexual orientation)\b/i, ar: /(مثلي|مثلية|متحول)/ },
  { group: 'financial hardship', en: /\b(in debt|bankrupt\w*|poor|broke|low income)\b/i, ar: /(ديون|مديون|مفلس|فقير|دخل منخفض)/ },
];
const SECOND_PERSON = /\b(you|your|are you|do you)\b|(أنت|أنتِ|هل أنت|هل تعاني|لديك|عندك)/i;

const DIGITS = /[0-9٠-٩]+(?:[.,][0-9٠-٩]+)?\s*%?/g;
const NUMBER_WORDS = /\b(one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|fifty|hundred|thousand|million|billion|double|triple|half|percent)\b|(?<![\u0600-\u06FF])[وبلكف]?(?:ال)?(?:واحد|اثنان|اثنين|ثلاث|أربع|اربع|خمس|ست|سبع|ثمان|تسع|عشر)(?:ة|ين|ون|ات|ا|ي|مائة|مئة)?(?![\u0600-\u06FF])|(?<![\u0600-\u06FF])[وبلكف]?(?:ال)?(?:عشرين|خمسين|مئة|مائة|مئات|ألف|ألفين|آلاف|مليون|ملايين|مليار|ضعف|نصف)(?![\u0600-\u06FF])/gi;
const SUPERLATIVE = /\b(best|#1|number one|guarantee\w*|risk[- ]free|100% (safe|sure)|never fails|cheapest|fastest)\b|(الأفضل|رقم ١|رقم 1|مضمون|ضمان|بدون مخاطر|الأرخص|الأسرع|لا مثيل)/gi;
const META_CLAIMS = /\b(meta[- ]approved|approved by (meta|facebook)|facebook recommends|verified by meta|instagram certified)\b|(معتمد من ميتا|موصى به من فيسبوك)/gi;

/** Meta's commonly recommended lengths. Treat as guidance and confirm in Ads Manager. */
export const LIMITS = { primaryText: 125, headline: 40 } as const;

export interface CopyCheckInput { headline: string; primaryText: string; verifiedNumbers?: string[] }

export function checkCopy({ headline, primaryText, verifiedNumbers = [] }: CopyCheckInput): { issues: CopyIssue[]; verdict: 'pass' | 'revise' | 'block' } {
  const text = `${headline}\n${primaryText}`;
  const issues: CopyIssue[] = [];

  for (const t of TRAITS) {
    const m = text.match(t.en) ?? text.match(t.ar);
    if (m) {
      const direct = SECOND_PERSON.test(text);
      issues.push({ rule: 'sensitive-trait', severity: direct ? 'block' : 'warn', match: m[0],
        message: direct ? `Implies a personal attribute (${t.group}) about the reader. Ad platforms do not allow this.` : `Mentions a sensitive topic (${t.group}). Make sure it does not target or imply the reader's traits.` });
    }
  }

  const verified = new Set(verifiedNumbers.map((n) => n.trim()));
  for (const m of text.match(DIGITS) ?? []) {
    if (!verified.has(m.trim())) issues.push({ rule: 'unsupported-number', severity: 'warn', match: m.trim(), message: 'A number needs a Verified Fact with a source before it can appear in an ad.' });
  }
  for (const m of text.match(NUMBER_WORDS) ?? []) {
    issues.push({ rule: 'number-in-words', severity: 'warn', match: m, message: 'A figure written in words still needs a Verified Fact with a source.' });
  }
  for (const m of text.match(SUPERLATIVE) ?? []) issues.push({ rule: 'superlative-or-guarantee', severity: 'warn', match: m, message: 'Superlatives and guarantees need proof, or should be removed.' });
  for (const m of text.match(META_CLAIMS) ?? []) issues.push({ rule: 'unverified-platform-claim', severity: 'block', match: m, message: 'Claims of platform approval are not allowed and are not verified.' });
  for (const p of personalDataProblems(text, 'The copy')) issues.push({ rule: 'personal-data', severity: 'block', message: p });

  if (headline.length > LIMITS.headline) issues.push({ rule: 'headline-length', severity: 'info', message: `Headline is ${headline.length} characters; ${LIMITS.headline} or fewer is the usual guidance (confirm in Ads Manager).` });
  if (primaryText.length > LIMITS.primaryText) issues.push({ rule: 'primary-text-length', severity: 'info', message: `Primary text is ${primaryText.length} characters; text after about ${LIMITS.primaryText} may be cut off (confirm in Ads Manager).` });
  if (!headline.trim() || !primaryText.trim()) issues.push({ rule: 'empty', severity: 'block', message: 'Headline and primary text are both needed.' });

  const verdict = issues.some((i) => i.severity === 'block') ? 'block' : issues.some((i) => i.severity === 'warn') ? 'revise' : 'pass';
  return { issues, verdict };
}
