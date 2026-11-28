/**
 * The small IndexedDB surface the reminder layers share. The page and the service worker both
 * import this (relative imports only): the worker cannot use the zustand stores, so it reads their
 * persisted JSON straight out of database 'selah' / object store 'state' — the same place
 * src/store/storage.ts writes to — and both sides keep one 'selah:notify' record next to it.
 */
import { createStore, del, get, update, type UseStore } from 'idb-keyval';
import { NOTIFY_KEY, parsePersisted, type NotifyRecord } from './logic';

let store: UseStore | null | undefined;
/** Used when IndexedDB is unavailable (private windows, odd webviews) so nothing ever throws. */
let memory: NotifyRecord = {};

function db(): UseStore | null {
  if (store !== undefined) return store;
  try {
    store = typeof indexedDB === 'undefined' ? null : createStore('selah', 'state');
  } catch {
    store = null;
  }
  return store;
}

const isRecord = (v: unknown): v is NotifyRecord =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The shared reminder record ({} before anything has been written). */
export async function readNotify(): Promise<NotifyRecord> {
  const s = db();
  if (!s) return memory;
  try {
    const value = await get<unknown>(NOTIFY_KEY, s);
    return isRecord(value) ? value : {};
  } catch {
    return memory;
  }
}

/** Atomically change the shared record. Returns the stored result. */
export async function writeNotify(
  change: (prev: NotifyRecord) => NotifyRecord,
): Promise<NotifyRecord> {
  const s = db();
  let next: NotifyRecord = change(memory);
  if (!s) {
    memory = next;
    return next;
  }
  try {
    await update<unknown>(
      NOTIFY_KEY,
      (prev) => {
        next = change(isRecord(prev) ? prev : {});
        return next;
      },
      s,
    );
  } catch {
    memory = next;
  }
  return next;
}

export async function clearNotify(): Promise<void> {
  memory = {};
  const s = db();
  if (!s) return;
  try {
    await del(NOTIFY_KEY, s);
  } catch {
    /* nothing to clear */
  }
}

/**
 * The `state` of a zustand-persisted store, read without zustand (for the service worker).
 * Undefined when the key has never been written — callers must treat that as "defaults".
 */
export async function readPersisted<T>(key: string): Promise<T | undefined> {
  const s = db();
  if (!s) return undefined;
  try {
    return parsePersisted<T>(await get<unknown>(key, s));
  } catch {
    return undefined;
  }
}
