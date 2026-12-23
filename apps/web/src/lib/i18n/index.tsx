import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { en, type Dict } from './en';
import { ar } from './ar';

export type Locale = 'en' | 'ar';
const KEY = 'aic.locale';
const DICTS: Record<Locale, Dict> = { en, ar };

// "nav.dashboard" style keys, checked by the type checker.
type Paths<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Paths<T[K], `${P}${K}.`>;
}[keyof T & string];
export type TKey = Paths<Dict>;

function lookup(dict: Dict, key: string): string | undefined {
  let node: unknown = dict;
  for (const part of key.split('.')) {
    if (node && typeof node === 'object' && part in node) node = (node as Record<string, unknown>)[part];
    else return undefined;
  }
  return typeof node === 'string' ? node : undefined;
}

interface I18nState {
  locale: Locale;
  dir: 'ltr' | 'rtl';
  setLocale: (l: Locale) => void;
  t: (key: TKey, vars?: Record<string, string | number>) => string;
  /** Translate a dynamic key (engine enum values); falls back to the raw value. */
  tx: (prefix: string, value: string) => string;
  formatNumber: (n: number, options?: Intl.NumberFormatOptions) => string;
  formatCurrency: (n: number, currency: string) => string;
  formatPercent: (n: number, digits?: number) => string;
  formatDate: (iso: string, options?: Intl.DateTimeFormatOptions) => string;
}

const I18nContext = createContext<I18nState | null>(null);

function readLocale(): Locale {
  try {
    return localStorage.getItem(KEY) === 'ar' ? 'ar' : 'en';
  } catch {
    return 'en';
  }
}

export function I18nProvider({ children, initial }: { children: ReactNode; initial?: Locale }) {
  const [locale, setLocaleState] = useState<Locale>(initial ?? readLocale);
  const dir = locale === 'ar' ? 'rtl' : 'ltr';

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
  }, [locale, dir]);

  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    try { localStorage.setItem(KEY, l); } catch { /* ignore */ }
  }, []);

  const value = useMemo<I18nState>(() => {
    // Western digits in both languages, so figures match the engine's reports.
    const tag = locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB';
    const t = (key: TKey, vars?: Record<string, string | number>) => {
      let s = lookup(DICTS[locale], key) ?? lookup(en, key) ?? key;
      if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
      return s;
    };
    return {
      locale, dir, setLocale, t,
      tx: (prefix, value) => lookup(DICTS[locale], `${prefix}.${value}`) ?? value,
      formatNumber: (n, options) => new Intl.NumberFormat(tag, options).format(n),
      formatCurrency: (n, currency) => new Intl.NumberFormat(tag, { style: 'currency', currency, maximumFractionDigits: 0 }).format(n),
      formatPercent: (n, digits = 0) => new Intl.NumberFormat(tag, { style: 'percent', maximumFractionDigits: digits }).format(n),
      formatDate: (iso, options) => new Intl.DateTimeFormat(tag, options ?? { dateStyle: 'medium' }).format(new Date(iso)),
    };
  }, [locale, dir, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}
