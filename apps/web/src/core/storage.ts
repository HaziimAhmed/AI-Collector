// Local storage for the app's own data (projects, tasks, knowledge, chats...).
// Everything stays in THIS browser on THIS device. Nothing is synced or sent.
// Keys are namespaced by user and project so private data never mixes:
//   aic.core.v1:u:<userId>:p:<projectId>:<collection>

export interface KV {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key?(index: number): string | null;
  readonly length?: number;
}

/** In-memory storage, used by tests and when the browser blocks localStorage. */
export class MemoryKV implements KV {
  private map = new Map<string, string>();
  getItem(k: string) { return this.map.has(k) ? this.map.get(k)! : null; }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
  removeItem(k: string) { this.map.delete(k); }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  get length() { return this.map.size; }
  keys() { return [...this.map.keys()]; }
}

export const PREFIX = 'aic.core.v1';

export function browserKV(): KV {
  try {
    const ls = globalThis.localStorage;
    const probe = `${PREFIX}:probe`;
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return ls;
  } catch {
    return new MemoryKV();
  }
}

export class Store {
  constructor(readonly kv: KV) {}

  read<T>(key: string, fallback: T): T {
    const raw = this.kv.getItem(`${PREFIX}:${key}`);
    if (raw == null) return fallback;
    try { return JSON.parse(raw) as T; } catch { return fallback; }
  }

  write<T>(key: string, value: T) { this.kv.setItem(`${PREFIX}:${key}`, JSON.stringify(value)); }
  remove(key: string) { this.kv.removeItem(`${PREFIX}:${key}`); }

  /** Removes every key of this app version (used by "Reset local data"). */
  clearAll() {
    const keys: string[] = [];
    const n = this.kv.length ?? 0;
    for (let i = 0; i < n; i += 1) {
      const k = this.kv.key?.(i);
      if (k && k.startsWith(`${PREFIX}:`)) keys.push(k);
    }
    keys.forEach((k) => this.kv.removeItem(k));
  }
}

export const userKey = (userId: string, name: string) => `u:${userId}:${name}`;
export const projectKey = (userId: string, projectId: string, name: string) => `u:${userId}:p:${projectId}:${name}`;

let seq = 0;
export function newId(prefix: string) {
  seq += 1;
  const rand = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rand}${seq}`;
}
