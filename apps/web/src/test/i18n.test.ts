import { describe, expect, it } from 'vitest';
import { en } from '@/lib/i18n/en';
import { ar } from '@/lib/i18n/ar';

const flat = (obj: object, prefix = ''): Record<string, string> => Object.fromEntries(
  Object.entries(obj).flatMap(([k, v]) => (typeof v === 'string' ? [[`${prefix}${k}`, v]] : Object.entries(flat(v as object, `${prefix}${k}.`)))),
);

describe('translations', () => {
  it('Arabic has every English key and no empty text', () => {
    const e = flat(en);
    const a = flat(ar);
    expect(Object.keys(a).sort()).toEqual(Object.keys(e).sort());
    for (const [k, v] of Object.entries(a)) expect(v.trim(), k).not.toBe('');
  });

  it('keeps placeholders in both languages', () => {
    const e = flat(en);
    const a = flat(ar);
    for (const [k, v] of Object.entries(e)) {
      const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
      expect(vars(a[k]), k).toEqual(vars(v));
    }
  });
});
