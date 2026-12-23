import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useI18n } from '@/lib/i18n';
import { Core, PermissionError } from './core';
import { ValidationError } from './validation';

const CoreContext = createContext<Core | null>(null);
let defaultCore: Core | null = null;
export const getDefaultCore = () => (defaultCore ??= new Core());

export function CoreProvider({ core, children }: { core?: Core; children: ReactNode }) {
  const [value] = useState(() => core ?? getDefaultCore());
  return <CoreContext.Provider value={value}>{children}</CoreContext.Provider>;
}

/** The local core; components re-render whenever it changes. */
export function useCore(): Core {
  const core = useContext(CoreContext);
  if (!core) throw new Error('useCore must be used inside CoreProvider');
  useSyncExternalStore(core.subscribe, core.getVersion, core.getVersion);
  return core;
}

/** Inline bilingual text for the newer screens: b('English', 'العربية'). */
export function useBi() {
  const { locale } = useI18n();
  return (en: string, ar: string) => (locale === 'ar' ? ar : en);
}

export function RequireSignIn({ children }: { children: ReactNode }) {
  const core = useCore();
  const location = useLocation();
  if (!core.session()) return <Navigate to="/signin" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

/** Turns core errors into a short message for the screen. */
export function errorText(e: unknown, b: (en: string, ar: string) => string): string {
  if (e instanceof PermissionError) {
    const map: Record<string, [string, string]> = {
      'owner-only': ['Only the owner profile can do this.', 'هذا متاح لملف المالك فقط.'],
      'role-lacks-level': ['Your profile cannot do this (read-only).', 'ملفك لا يملك هذه الصلاحية (قراءة فقط).'],
      'needs-backend': ['This needs a backend server that does not exist yet.', 'هذا يحتاج خادمًا خلفيًا غير موجود بعد.'],
      'not-signed-in': ['Sign in first.', 'سجّل الدخول أولًا.'],
    };
    const [en, ar] = map[e.reason] ?? ['Not allowed.', 'غير مسموح.'];
    return b(en, ar);
  }
  if (e instanceof ValidationError) return e.problems.join(' ');
  return e instanceof Error ? e.message : String(e);
}
