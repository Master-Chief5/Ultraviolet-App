/** The app's persisted state. Import stores from here. */
import { useEffect, useState } from 'react';
import { useSettings } from './settings';
import { useProgress } from './progress';
import { useDaily } from './daily';
import { useJournal } from './journal';
import { useSaved } from './saved';

export * from './settings';
export * from './progress';
export * from './daily';
export * from './journal';
export * from './saved';
export { appStorage, requestPersistentStorage, STORAGE_KEYS } from './storage';

const STORES = [useSettings, useProgress, useDaily, useJournal, useSaved] as const;

/** True once every persisted store has loaded from IndexedDB. */
export function storesHydrated(): boolean {
  return STORES.every((s) => s.persist.hasHydrated());
}

/** Resolves when every store has hydrated. */
export function whenHydrated(): Promise<void> {
  return new Promise((resolve) => {
    if (storesHydrated()) return resolve();
    const unsubs = STORES.map((s) =>
      s.persist.onFinishHydration(() => {
        if (storesHydrated()) {
          unsubs.forEach((u) => u());
          resolve();
        }
      }),
    );
  });
}

/** React hook: false until the stores are ready. Gate the UI on this to avoid flashing defaults. */
export function useHydrated(): boolean {
  const [ready, setReady] = useState(storesHydrated);
  useEffect(() => {
    let alive = true;
    void whenHydrated().then(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, []);
  return ready;
}
