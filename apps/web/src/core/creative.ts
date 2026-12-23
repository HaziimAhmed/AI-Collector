// Creative Studio: template-based ad copy in English, Modern Standard Arabic and
// Egyptian Arabic, an image brief, a short-video storyboard and a CSV export.
//
// Everything here is deterministic text built from the owner's own brief. It is
// NOT written by AI and the screens say so. AI writing needs a provider and the
// owner's Stage 2 approval; nothing here connects to anything. Every variant is
// run through checkCopy, the same compliance check used everywhere else.

import { checkCopy, type CopyIssue } from './copy';

export type Language = 'en' | 'ar-msa' | 'ar-eg';
export const LANGUAGES: { value: Language; en: string; ar: string; label: string }[] = [
  { value: 'en', en: 'English', ar: 'الإنجليزية', label: 'English' },
  { value: 'ar-msa', en: 'Arabic (Modern Standard)', ar: 'العربية الفصحى', label: 'العربية الفصحى' },
  { value: 'ar-eg', en: 'Arabic (Egyptian)', ar: 'العربية المصرية', label: 'العربية المصرية' },
];
export const isArabic = (l: Language) => l !== 'en';

export const ANGLES = ['pain', 'gain', 'proof', 'offer'] as const;
export type Angle = (typeof ANGLES)[number];
export const ANGLE_LABELS: Record<Angle, { en: string; ar: string }> = {
  pain: { en: 'Problem', ar: 'المشكلة' },
  gain: { en: 'Benefit', ar: 'الفائدة' },
  proof: { en: 'Show it', ar: 'أرِ العميل' },
  offer: { en: 'Invite', ar: 'دعوة' },
};

/** Buttons Meta offers on ads. Confirm the exact list in Ads Manager. */
export const CTAS = ['learn-more', 'send-message', 'sign-up', 'contact-us'] as const;
export type Cta = (typeof CTAS)[number];
const CTA_LABEL: Record<Cta, { en: string; ar: string }> = {
  'learn-more': { en: 'Learn more', ar: 'اعرف المزيد' },
  'send-message': { en: 'Send message', ar: 'أرسل رسالة' },
  'sign-up': { en: 'Sign up', ar: 'سجّل الآن' },
  'contact-us': { en: 'Contact us', ar: 'تواصل معنا' },
};
export const ctaLabel = (cta: Cta, language: Language) => CTA_LABEL[cta][isArabic(language) ? 'ar' : 'en'];

export interface Brief { product: string; audience: string; benefit: string; language: Language; cta: Cta }
export interface Variant { angle: Angle; headline: string; primaryText: string; description: string; cta: Cta; language: Language }

interface Template { headline: string; text: string; description: string }
// Wording rule for every language: a variable is never given a prefix (Arabic "ل" or "بـ") and the
// product is never the subject of a gendered or plural verb, because a template cannot know the
// gender or number of what the owner types. Each text addresses the audience with an imperative.
const TEMPLATES: Record<Language, Record<Angle, Template>> = {
  en: {
    pain: { headline: 'Struggling to get {benefit}?', text: 'For {audience}: work towards {benefit} step by step with {product}. See how it works.', description: 'A simpler way to start' },
    gain: { headline: '{benefit}, made simple', text: 'For {audience}: go at your own pace with {product} and work towards {benefit}.', description: 'Start at your own pace' },
    proof: { headline: 'See {product} in action', text: 'For {audience}: see {product} in action for {benefit}. Judge it yourself.', description: 'See it for yourself' },
    offer: { headline: 'Try {product}', text: 'For {audience}: try {product} for {benefit}. Learn more and decide.', description: 'Learn more and decide' },
  },
  'ar-msa': {
    pain: { headline: 'هل تريدون {benefit}؟', text: '{audience}، ابدؤوا خطوة بخطوة نحو {benefit} مع {product}. اكتشفوا التفاصيل.', description: 'بداية أبسط' },
    gain: { headline: '{benefit} بكل بساطة', text: '{audience}، ابدؤوا بالسرعة التي تناسبكم مع {product} نحو {benefit}.', description: 'ابدؤوا بالسرعة التي تناسبكم' },
    proof: { headline: 'شاهدوا {product} عمليًا', text: '{audience}، شاهدوا {product} عمليًا من أجل {benefit}. وقرّروا بأنفسكم.', description: 'اطّلعوا بأنفسكم' },
    offer: { headline: 'جرّبوا {product}', text: '{audience}، جرّبوا {product} من أجل {benefit}. اعرفوا المزيد ثم قرّروا.', description: 'اعرفوا المزيد ثم قرّروا' },
  },
  'ar-eg': {
    pain: { headline: 'عايزين {benefit}؟', text: '{audience}، ابدأوا خطوة بخطوة ناحية {benefit} مع {product}. شوفوا التفاصيل.', description: 'بداية أسهل' },
    gain: { headline: '{benefit} من غير تعقيد', text: '{audience}، ابدأوا على مهلكم مع {product} وخدوا خطوة ناحية {benefit}.', description: 'ابدأوا على مهلكم' },
    proof: { headline: 'شوفوا {product} بنفسكم', text: '{audience}، اتفرجوا على {product} في الواقع علشان {benefit}. واحكموا بنفسكم.', description: 'احكموا بنفسكم' },
    offer: { headline: 'جرّبوا {product}', text: '{audience}، جرّبوا {product} علشان {benefit}. اسألونا وقرّروا.', description: 'اسألونا وقرّروا' },
  },
};

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const fill = (s: string, b: Brief) => s.replaceAll('{product}', clean(b.product)).replaceAll('{audience}', clean(b.audience)).replaceAll('{benefit}', clean(b.benefit));

export function briefProblem(b: Brief): string | null {
  if (!clean(b.product) || !clean(b.audience) || !clean(b.benefit)) return 'missing';
  return null;
}

/** Four variants, one per angle. Empty when the brief is incomplete. */
export function draftVariants(b: Brief): Variant[] {
  if (briefProblem(b)) return [];
  return ANGLES.map((angle) => {
    const t = TEMPLATES[b.language][angle];
    return { angle, headline: fill(t.headline, b), primaryText: fill(t.text, b), description: fill(t.description, b), cta: b.cta, language: b.language };
  });
}

/**
 * The compliance check for a variant. Headline and primary text get the full
 * check (including length guidance). The short description is checked for the
 * content rules only, and anything already reported is not listed twice.
 */
export function checkVariant(v: Pick<Variant, 'headline' | 'primaryText' | 'description'>, verifiedNumbers: string[] = []) {
  const main = checkCopy({ headline: v.headline, primaryText: v.primaryText, verifiedNumbers });
  const issues = [...main.issues];
  if (v.description.trim()) {
    const LENGTH_RULES = new Set(['headline-length', 'primary-text-length', 'empty']);
    const seen = new Set(issues.map((i) => `${i.rule}|${i.match ?? ''}`));
    for (const i of checkCopy({ headline: v.description, primaryText: v.description, verifiedNumbers }).issues) {
      const key = `${i.rule}|${i.match ?? ''}`;
      if (LENGTH_RULES.has(i.rule) || seen.has(key)) continue;
      seen.add(key);
      issues.push(i);
    }
  }
  const verdict = issues.some((i) => i.severity === 'block') ? 'block' : issues.some((i) => i.severity === 'warn') ? 'revise' : 'pass';
  return { issues, verdict } as { issues: CopyIssue[]; verdict: 'pass' | 'revise' | 'block' };
}

// ---------- image brief ----------
export interface ImageConcept { id: string; title: { en: string; ar: string }; prompt: string; onImageText: string }
export const IMAGE_DONT: { en: string; ar: string }[] = [
  { en: 'No before-and-after comparisons.', ar: 'بدون مقارنات قبل وبعد.' },
  { en: 'No text on the image about the viewer (health, money, religion and similar traits).', ar: 'بدون نص على الصورة عن المشاهد (الصحة أو المال أو الدين وما شابه).' },
  { en: 'No numbers, prices or results that are not verified with a source.', ar: 'بدون أرقام أو أسعار أو نتائج غير موثّقة بمصدر.' },
  { en: 'Show only what the product really is. Mark any edited or staged visual as such.', ar: 'أظهر فقط ما هو عليه المنتج فعلًا. وضّح أي صورة معدّلة أو مجهّزة.' },
  { en: 'No fake testimonials, logos you do not own, or "approved by Meta" badges.', ar: 'بدون شهادات مزيفة أو شعارات لا تملكها أو شارات "معتمد من ميتا".' },
];

/** Three image concepts as text prompts in English (image tools work best in English) with the on-image text in the chosen language. */
export function imageConcepts(b: Brief, v: Variant): ImageConcept[] {
  const product = clean(b.product);
  const audience = clean(b.audience);
  const benefit = clean(b.benefit);
  return [
    { id: 'hero', title: { en: 'Product hero shot', ar: 'لقطة رئيسية للمنتج' },
      prompt: `Clean, well-lit photo of ${product} as the single subject, simple uncluttered background, natural colours, space at the top for a short headline, no people, no text in the image.`,
      onImageText: v.headline },
    { id: 'in-use', title: { en: 'In use', ar: 'أثناء الاستخدام' },
      prompt: `Natural, candid photo showing ${product} being used for ${benefit}, everyday setting, realistic lighting, hands or the scene only (no close-up faces), calm and trustworthy mood.`,
      onImageText: v.description },
    { id: 'benefit', title: { en: 'Simple benefit graphic', ar: 'رسم بسيط للفائدة' },
      prompt: `Minimal flat design card about ${benefit} for ${audience}: one clear icon, plenty of empty space, two brand colours, large readable text area, no photos of people.`,
      onImageText: v.headline },
  ];
}

// ---------- video storyboard ----------
export interface Scene { seconds: string; visual: { en: string; ar: string }; onScreenText: string; voiceover: string }

/** A 15-second vertical storyboard (9:16) built from a checked variant. */
export function storyboard(b: Brief, v: Variant): Scene[] {
  const product = clean(b.product);
  const benefit = clean(b.benefit);
  const cta = ctaLabel(v.cta, v.language);
  const sentences = v.primaryText.split(/(?<=[.؟?!۔])\s+/).filter(Boolean);
  const first = sentences[0] ?? v.primaryText;
  const rest = sentences.slice(1).join(' ') || v.description;
  return [
    { seconds: '0-3', visual: { en: `Close shot of ${product}. Movement in the first second to stop the scroll.`, ar: `لقطة قريبة. المنتج: ${product}. حركة في الثانية الأولى لجذب الانتباه.` }, onScreenText: v.headline, voiceover: v.headline },
    { seconds: '3-8', visual: { en: `Show ${product} in real use for ${benefit}. Steady shots, natural light.`, ar: `أظهر ${product} أثناء استخدامه الفعلي من أجل ${benefit}. لقطات ثابتة وإضاءة طبيعية.` }, onScreenText: first, voiceover: first },
    { seconds: '8-12', visual: { en: 'One more angle or detail that supports the message. Only what is real and verified.', ar: 'زاوية أو تفصيل آخر يدعم الرسالة. فقط ما هو حقيقي وموثّق.' }, onScreenText: v.description, voiceover: rest },
    { seconds: '12-15', visual: { en: `End card with ${product} and the ${cta} button area clear.`, ar: `بطاقة ختامية فيها ${product} مع ترك مساحة لزر "${cta}".` }, onScreenText: cta, voiceover: cta },
  ];
}

// ---------- export ----------
export interface SavedDraft {
  id: string; at: string; status: string; verdict: string;
  headline: string; primaryText: string; description?: string; cta?: string; language?: string; angle?: string;
}

/** Spreadsheet programs run cells that start with = + - @ as formulas. Neutralise them. */
export function safeCell(value: unknown): string {
  const s = String(value ?? '').replace(/\r?\n/g, ' ');
  const guarded = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",]/.test(guarded) ? `"${guarded.replaceAll('"', '""')}"` : guarded;
}

export const CSV_HEADER = ['saved_at', 'language', 'angle', 'headline', 'primary_text', 'description', 'button', 'compliance', 'status'] as const;

/** UTF-8 CSV with a byte order mark so Excel reads Arabic correctly. */
export function draftsToCsv(drafts: SavedDraft[]): string {
  const rows = drafts.map((d) => [d.at, d.language ?? '', d.angle ?? '', d.headline, d.primaryText, d.description ?? '', d.cta ?? '', d.verdict, d.status].map(safeCell).join(','));
  return `﻿${[CSV_HEADER.join(','), ...rows].join('\r\n')}\r\n`;
}

export function variantAsText(v: Pick<Variant, 'headline' | 'primaryText' | 'description' | 'cta' | 'language'>): string {
  return `${v.headline}\n\n${v.primaryText}\n\n${v.description}\n[${ctaLabel(v.cta, v.language)}]`;
}
