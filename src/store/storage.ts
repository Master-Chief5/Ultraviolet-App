/**
 * Persistence for the zustand stores: IndexedDB (via idb-keyval) with a localStorage fallback
 * and finally an in-memory fallback, so the app never crashes in private mode or odd webviews.
 */
import { get, set, del, createStore, type UseStore } from 'idb-keyval';
import type { StateStorage } from 'zustand/middleware';

const memory = new Map<string, string>();
let idb: UseStore | null | undefined; // undefined = not probed yet, null = unavailable
let probe: Promise<UseStore | null> | undefined;

function openIdb(): Promise<UseStore | null> {
  if (idb !== undefined) return Promise.resolve(idb);
  if (!probe) {
    probe = (async () => {
      try {
        if (typeof indexedDB === 'undefined') throw new Error('no indexedDB');
        const store = createStore('selah', 'state');
        // Touch the database so failures (private mode, blocked storage) surface now.
        await get('__probe__', store);
        idb = store;
      } catch {
        idb = null;
      }
      return idb;
    })();
  }
  return probe;
}

function lsGet(name: string): string | null {
  try {
    return localStorage.getItem(name);
  } catch {
    return memory.get(name) ?? null;
  }
}
function lsSet(name: string, value: string): void {
  try {
    localStorage.setItem(name, value);
  } catch {
    memory.set(name, value);
  }
}
function lsDel(name: string): void {
  try {
    localStorage.removeItem(name);
  } catch {
    /* ignore */
  }
  memory.delete(name);
}

/** Async key/value storage used by every persisted store. */
export const appStorage: StateStorage = {
  async getItem(name) {
    const store = await openIdb();
    if (store) {
      try {
        const v = await get<string>(name, store);
        if (v !== undefined) return v;
      } catch {
        /* fall through */
      }
    }
    return lsGet(name);
  },
  async setItem(name, value) {
    const store = await openIdb();
    if (store) {
      try {
        await set(name, value, store);
        return;
      } catch {
        /* fall through */
      }
    }
    lsSet(name, value);
  },
  async removeItem(name) {
    const store = await openIdb();
    if (store) {
      try {
        await del(name, store);
      } catch {
        /* ignore */
      }
    }
    lsDel(name);
  },
};

/** Ask the browser not to evict our data under storage pressure. Safe to call repeatedly. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage?.persist) {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    }
  } catch {
    /* ignore */
  }
  return false;
}

export const STORAGE_KEYS = {
  settings: 'selah:settings',
  progress: 'selah:progress',
  daily: 'selah:daily',
  journal: 'selah:journal',
  saved: 'selah:saved',
  account: 'selah:account',
  syncMeta: 'selah:sync-meta',
} as const;
