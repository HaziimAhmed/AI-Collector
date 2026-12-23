// The engine project the owner is working in (engine mode). Only the project's
// id is kept in this browser; its name, items and decisions live in the local
// store behind the bridge. Clearing it just means "no project chosen".
import { useSyncExternalStore } from 'react';

export const ACTIVE_PROJECT_KEY = 'aic.engine.projectId';
const ID = /^[0-9a-f-]{36}$/;
const listeners = new Set<() => void>();

export function getActiveProject(): string | null {
  try {
    const v = globalThis.localStorage?.getItem(ACTIVE_PROJECT_KEY) ?? null;
    return v && ID.test(v) ? v : null;
  } catch {
    return null;
  }
}

export function setActiveProject(id: string | null) {
  try {
    if (id && ID.test(id)) globalThis.localStorage?.setItem(ACTIVE_PROJECT_KEY, id);
    else globalThis.localStorage?.removeItem(ACTIVE_PROJECT_KEY);
  } catch { /* storage unavailable: the choice lasts for this page only */ }
  listeners.forEach((l) => l());
}

export function useActiveProject(): string | null {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, getActiveProject, () => null);
}
