/** Recent searches, kept per device in localStorage (a convenience, never critical). */
export const RECENT_KEY = 'selah:search:recent';
export const RECENT_CAP = 12;

/** Newest first; case-insensitive de-duplication; capped. */
export function pushRecent(list: readonly string[], query: string, cap = RECENT_CAP): string[] {
  const q = query.trim().replace(/\s+/g, ' ');
  if (!q) return [...list];
  const lower = q.toLowerCase();
  return [q, ...list.filter((x) => x.toLowerCase() !== lower)].slice(0, cap);
}

export function removeRecent(list: readonly string[], query: string): string[] {
  const lower = query.trim().toLowerCase();
  return list.filter((x) => x.toLowerCase() !== lower);
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function storage(): StorageLike | undefined {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : undefined;
  } catch {
    return undefined;
  }
}

export function loadRecent(store: StorageLike | undefined = storage()): string[] {
  try {
    const raw = store?.getItem(RECENT_KEY);
    const v: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').slice(0, RECENT_CAP) : [];
  } catch {
    return [];
  }
}

export function saveRecent(list: readonly string[], store: StorageLike | undefined = storage()): void {
  try {
    store?.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_CAP)));
  } catch {
    /* private mode / quota: ignore */
  }
}
