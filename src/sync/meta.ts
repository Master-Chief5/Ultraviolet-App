/**
 * Sync bookkeeping that the feature stores do not keep themselves: tombstones for deleted journal
 * entries and saved verses, "unread" marks for chapters un-ticked by hand, and when the synced
 * settings last changed. Maintained by SUBSCRIBING to the stores and diffing previous vs next
 * state, so the feature stores stay as they are. Suppressed while a merged document is applied.
 */
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { appStorage, STORAGE_KEYS } from '@/store/storage';
import { useJournal } from '@/store/journal';
import { useSaved } from '@/store/saved';
import { useProgress } from '@/store/progress';
import { useSettings } from '@/store/settings';
import { useDaily } from '@/store/daily';
import { stable, syncedSettings, type Tombstones } from './doc';

export interface SyncMeta {
  journalDeleted: Tombstones;
  savedDeleted: Tombstones;
  unread: Tombstones;
  /** When the synced settings last changed on this device ('' = never) */
  settingsUpdatedAt: string;
}

interface SyncMetaState extends SyncMeta {
  patch: (p: Partial<SyncMeta>) => void;
  reset: () => void;
}

const emptyMeta = (): SyncMeta => ({ journalDeleted: {}, savedDeleted: {}, unread: {}, settingsUpdatedAt: '' });

export const useSyncMeta = create<SyncMetaState>()(
  persist(
    (set) => ({
      ...emptyMeta(),
      patch: (p) => set(p),
      reset: () => set(emptyMeta()),
    }),
    {
      name: STORAGE_KEYS.syncMeta,
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: ({ journalDeleted, savedDeleted, unread, settingsUpdatedAt }) => ({ journalDeleted, savedDeleted, unread, settingsUpdatedAt }),
    },
  ),
);

export function metaSnapshot(): SyncMeta {
  const { journalDeleted, savedDeleted, unread, settingsUpdatedAt } = useSyncMeta.getState();
  return { journalDeleted, savedDeleted, unread, settingsUpdatedAt };
}

let applying = 0;

/** Run `fn` (which writes merged data into the stores) without recording it as local edits. */
export function whileApplying(fn: () => void): void {
  applying++;
  try {
    fn();
  } finally {
    applying--;
  }
}

/** Ids removed from `prev` → tombstoned; ids that came back (undo) → tombstone dropped. */
export function diffTombs(tombs: Tombstones, prev: Iterable<string>, next: Iterable<string>, now: string): Tombstones | null {
  const before = new Set(prev);
  const after = new Set(next);
  let out: Tombstones | null = null;
  for (const id of before) if (!after.has(id)) (out ??= { ...tombs })[id] = now;
  for (const id of after) if (!before.has(id) && tombs[id]) delete (out ??= { ...tombs })[id];
  return out;
}

/**
 * Start recording deletions and settings changes. Call once, after the stores have hydrated.
 * `onLocalChange` fires for every user edit to any synced store (not for applied merges).
 */
export function trackChanges(onLocalChange: () => void, now: () => Date = () => new Date()): () => void {
  const iso = () => now().toISOString();
  // A device that already holds the user's own settings: they count as set now, so a fresh
  // device's defaults never beat them.
  const meta = useSyncMeta.getState();
  if (!meta.settingsUpdatedAt && useSettings.getState().onboarded) meta.patch({ settingsUpdatedAt: iso() });

  const unsubs = [
    useJournal.subscribe((next, prev) => {
      if (applying || next.entries === prev.entries) return;
      const t = diffTombs(useSyncMeta.getState().journalDeleted, prev.entries.map((e) => e.id), next.entries.map((e) => e.id), iso());
      if (t) useSyncMeta.getState().patch({ journalDeleted: t });
      onLocalChange();
    }),
    useSaved.subscribe((next, prev) => {
      if (applying || next.verses === prev.verses) return;
      const t = diffTombs(useSyncMeta.getState().savedDeleted, prev.verses.map((v) => v.id), next.verses.map((v) => v.id), iso());
      if (t) useSyncMeta.getState().patch({ savedDeleted: t });
      onLocalChange();
    }),
    useProgress.subscribe((next, prev) => {
      if (applying || (next.read === prev.read && next.log === prev.log)) return;
      if (next.read !== prev.read) {
        const t = diffTombs(useSyncMeta.getState().unread, Object.keys(prev.read), Object.keys(next.read), iso());
        if (t) useSyncMeta.getState().patch({ unread: t });
      }
      onLocalChange();
    }),
    useDaily.subscribe((next, prev) => {
      if (!applying && next.days !== prev.days) onLocalChange();
    }),
    useSettings.subscribe((next, prev) => {
      if (applying) return;
      if (stable(syncedSettings(next)) === stable(syncedSettings(prev))) return;
      useSyncMeta.getState().patch({ settingsUpdatedAt: iso() });
      onLocalChange();
    }),
  ];
  return () => unsubs.forEach((u) => u());
}
