import { describe, expect, it } from 'vitest';
import { checkCopy } from '@/core/copy';
import {
  ANGLES, CSV_HEADER, CTAS, LANGUAGES, checkVariant, ctaLabel, draftVariants, draftsToCsv, imageConcepts, safeCell, storyboard, variantAsText,
  type Brief, type Language, type SavedDraft,
} from '@/core/creative';

const CLEAN: Record<Language, Pick<Brief, 'product' | 'audience' | 'benefit'>> = {
  en: { product: 'Photo course', audience: 'beginners', benefit: 'better photos' },
  'ar-msa': { product: 'دورة التصوير', audience: 'المبتدئين', benefit: 'صور أفضل' },
  'ar-eg': { product: 'دورة التصوير', audience: 'المبتدئين', benefit: 'صور أحسن' },
};
const brief = (language: Language, over: Partial<Brief> = {}): Brief => ({ ...CLEAN[language], language, cta: 'learn-more', ...over });

describe('creative studio: variants', () => {
  for (const { value: language } of LANGUAGES) {
    it(`${language}: four variants (one per angle) that pass the compliance check and fit the length guidance`, () => {
      const v = draftVariants(brief(language));
      expect(v.map((x) => x.angle)).toEqual([...ANGLES]);
      expect(new Set(v.map((x) => x.headline)).size).toBe(4);
      for (const x of v) {
        const r = checkVariant(x);
        expect(r.issues, `${language}/${x.angle}`).toEqual([]);
        expect(r.verdict).toBe('pass');
        expect(x.headline.length).toBeLessThanOrEqual(40);
        expect(x.primaryText.length).toBeLessThanOrEqual(125);
        expect(x.cta).toBe('learn-more');
        expect(x.language).toBe(language);
      }
    });
  }

  it('the Egyptian templates differ from the Modern Standard ones', () => {
    const eg = draftVariants(brief('ar-eg')).map((x) => x.primaryText);
    const msa = draftVariants(brief('ar-msa', CLEAN['ar-eg'])).map((x) => x.primaryText);
    for (let i = 0; i < 4; i++) expect(eg[i]).not.toBe(msa[i]);
  });

  it('no template glues a prefix onto a variable or lets the product govern a verb (Arabic gender and number)', () => {
    for (const { value: language } of LANGUAGES) {
      for (const v of draftVariants({ product: '@@P', audience: '@@A', benefit: '@@B', language, cta: 'learn-more' })) {
        for (const text of [v.headline, v.primaryText, v.description]) {
          expect(text, `${language}/${v.angle}`).not.toMatch(/[لبكفو]ـ@@/);   // tatweel prefix glued to a variable
          expect(text, `${language}/${v.angle}`).not.toMatch(/(^|\s)[لب]@@/);  // one-letter prefix glued to a variable
          expect(text, `${language}/${v.angle}`).not.toMatch(/@@P\s+(هي|ه|يـ|بـ|ات)/);  // the product followed directly by a verb
        }
      }
    }
  });

  it('an incomplete brief gives no variants, and whitespace is tidied', () => {
    expect(draftVariants(brief('en', { product: '  ' }))).toEqual([]);
    expect(draftVariants(brief('en', { benefit: '' }))).toEqual([]);
    expect(draftVariants(brief('en', { product: '  Photo   course ' }))[2].headline).toBe('See Photo course in action');
  });

  it('personal data in the brief is blocked on every variant; unsupported numbers are flagged', () => {
    for (const x of draftVariants(brief('en', { product: 'Photo course, call 01012345678' }))) expect(checkVariant(x).verdict).toBe('block');
    for (const x of draftVariants(brief('en', { benefit: 'save 30% on photos' }))) expect(checkVariant(x).issues.map((i) => i.rule)).toContain('unsupported-number');
    expect(draftVariants(brief('en', { benefit: 'save 30% on photos' })).every((x) => checkVariant(x, ['30%']).issues.every((i) => i.rule !== 'unsupported-number'))).toBe(true);
  });

  it('the description is checked too, and a problem is reported once', () => {
    const v = { headline: 'Learn photography', primaryText: 'A simple course.', description: 'The best, guaranteed' };
    const rules = checkVariant(v).issues.map((i) => i.rule);
    expect(rules).toContain('superlative-or-guarantee');
    const twice = checkVariant({ ...v, primaryText: 'The best course, guaranteed' }).issues.filter((i) => i.rule === 'superlative-or-guarantee' && i.match === 'best');
    expect(twice).toHaveLength(1);
  });

  it('the shipped check is the same one used everywhere (no second rule set)', () => {
    const v = { headline: 'Meta-approved course', primaryText: 'Learn.', description: '' };
    expect(checkVariant(v).verdict).toBe(checkCopy({ headline: v.headline, primaryText: v.primaryText }).verdict);
  });

  it('buttons have an English and an Arabic label', () => {
    for (const c of CTAS) { expect(ctaLabel(c, 'en')).toMatch(/^[A-Za-z ]+$/); expect(ctaLabel(c, 'ar-eg')).toMatch(/[ء-ي]/); }
  });
});

describe('creative studio: image brief and storyboard', () => {
  const b = brief('en');
  const v = draftVariants(b)[1];
  it('three image concepts that use the brief, add no figures and carry the don\'ts', () => {
    const c = imageConcepts(b, v);
    expect(c).toHaveLength(3);
    for (const x of c) {
      expect(x.prompt).toMatch(/Photo course|better photos/);
      expect(x.prompt).not.toMatch(/[0-9]/);
      expect(x.onImageText.length).toBeGreaterThan(0);
    }
  });
  for (const language of ['en', 'ar-msa', 'ar-eg'] as const) {
    it(`${language}: a 15-second storyboard in four scenes that ends on the button; its text passes the check`, () => {
      const bb = brief(language);
      const x = draftVariants(bb)[0];
      const s = storyboard(bb, x);
      expect(s.map((r) => r.seconds)).toEqual(['0-3', '3-8', '8-12', '12-15']);
      expect(s.at(-1)!.onScreenText).toBe(ctaLabel('learn-more', language));
      for (const scene of s.slice(0, 3)) {
        expect(scene.onScreenText.length).toBeGreaterThan(0);
        expect(checkCopy({ headline: scene.onScreenText.slice(0, 40), primaryText: scene.voiceover }).verdict).toBe('pass');
      }
    });
  }
  it('text for copying contains the headline, text, description and button', () => {
    const t = variantAsText(v);
    expect(t).toContain(v.headline); expect(t).toContain(v.primaryText); expect(t).toContain('[Learn more]');
  });
});

describe('creative studio: CSV export', () => {
  const d = (over: Partial<SavedDraft> = {}): SavedDraft => ({ id: 'copy-1', at: '2026-12-12T10:00:00.000Z', status: 'draft-needs-owner-approval', verdict: 'pass', headline: 'Photo course', primaryText: 'Learn, step by step.', ...over });
  it('neutralises spreadsheet formulas and keeps commas, quotes and Arabic', () => {
    expect(safeCell('=1+1')).toBe("'=1+1");
    expect(safeCell('+20 100 000')).toBe("'+20 100 000");
    expect(safeCell('-5')).toBe("'-5");
    expect(safeCell('@cmd')).toBe("'@cmd");
    expect(safeCell('a, "b"')).toBe('"a, ""b"""');
    expect(safeCell('line1\nline2')).toBe('line1 line2');
    expect(safeCell('عنوان، بفاصلة')).toBe('عنوان، بفاصلة'); // the Arabic comma is not a CSV separator
    expect(safeCell(undefined)).toBe('');
  });
  it('writes a BOM, the header and one row per draft', () => {
    const csv = draftsToCsv([d(), d({ headline: '=HYPERLINK("x")', language: 'ar-eg', angle: 'gain', description: 'وصف', cta: 'learn-more' })]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const lines = csv.slice(1).trimEnd().split('\r\n');
    expect(lines[0]).toBe(CSV_HEADER.join(','));
    expect(lines).toHaveLength(3);
    expect(lines[2]).toContain(`"'=HYPERLINK(""x"")"`);
    expect(lines[2]).toContain('وصف');
  });
  it('an empty list still gives a header', () => {
    expect(draftsToCsv([]).slice(1).trim()).toBe(CSV_HEADER.join(','));
  });
});

describe('storyboard wording', () => {
  it('Arabic scenes never glue a prefix onto the product name', () => {
    for (const language of ['ar-msa', 'ar-eg'] as const) {
      const brief: Brief = { ...CLEAN[language], language, cta: 'learn-more' };
      const v = draftVariants(brief)[0];
      for (const scene of storyboard(brief, v)) {
        expect(scene.visual.ar, `${language} ${scene.seconds}`).not.toMatch(/[لبكفو]ـ/);
      }
    }
  });
});
