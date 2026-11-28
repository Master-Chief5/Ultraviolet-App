import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { parseChapterKey, type ChapterKey } from '@/lib/canon';
import { dayKey, type DayKey } from '@/lib/dates';
import { appStorage, STORAGE_KEYS } from './storage';

/** How a chapter came to be marked as read. 'manual' = ticked off in the progress map (no streak credit). */
export type ReadSource = 'daily' | 'reader' | 'manual';

export interface ReadRecord {
  /** ISO timestamp of the first time it was read */
  first: string;
  /** ISO timestamp of the most recent read */
  last: string;
  /** Times read */
  count: number;
}

export interface ReadEvent {
  key: ChapterKey;
  /** ISO timestamp */
  at: string;
  /** Local day of the read */
  day: DayKey;
  source: ReadSource;
}

export interface ProgressData {
  /** Every chapter that has been read, by ChapterKey ("JHN.3") */
  read: Record<ChapterKey, ReadRecord>;
  /** Chronological log of reading sessions (used for streaks, the calendar and pace) */
  log: ReadEvent[];
}

export interface ProgressState extends ProgressData {
  /** Mark a chapter read. Reading the same chapter again the same day does not add a second log event. */
  markRead: (key: ChapterKey, source: ReadSource, at?: Date) => void;
  /** Mark several chapters (e.g. a whole book) — always 'manual', no log events. */
  markMany: (keys: ChapterKey[]) => void;
  /** Remove chapters from the read set (their manual log events are removed too). */
  unmark: (keys: ChapterKey[]) => void;
  isRead: (key: ChapterKey) => boolean;
  reset: () => void;
  replace: (data: ProgressData) => void;
}

const empty = (): ProgressData => ({ read: {}, log: [] });

export const useProgress = create<ProgressState>()(
  persist(
    (set, get) => ({
      ...empty(),
      markRead: (key, source, at = new Date()) => {
        if (!parseChapterKey(key)) return;
        const iso = at.toISOString();
        const day = dayKey(at);
        set((s) => {
          const prev = s.read[key];
          const already = s.log.some((e) => e.key === key && e.day === day && e.source !== 'manual');
          const countsAsSession = source !== 'manual' && !already;
          const record: ReadRecord = prev
            ? { first: prev.first, last: iso, count: prev.count + (countsAsSession ? 1 : 0) }
            : { first: iso, last: iso, count: 1 };
          const log = countsAsSession ? [...s.log, { key, at: iso, day, source }] : s.log;
          return { read: { ...s.read, [key]: record }, log };
        });
      },
      markMany: (keys) => {
        const iso = new Date().toISOString();
        set((s) => {
          const read = { ...s.read };
          for (const key of keys) {
            if (!parseChapterKey(key) || read[key]) continue;
            read[key] = { first: iso, last: iso, count: 1 };
          }
          return { read };
        });
      },
      unmark: (keys) => {
        const drop = new Set(keys);
        set((s) => {
          const read = { ...s.read };
          for (const k of drop) delete read[k];
          return { read, log: s.log.filter((e) => !(drop.has(e.key) && e.source === 'manual')) };
        });
      },
      isRead: (key) => Boolean(get().read[key]),
      reset: () => set(empty()),
      replace: (data) => set({ read: { ...data.read }, log: [...data.log] }),
    }),
    {
      name: STORAGE_KEYS.progress,
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: (s) => ({ read: s.read, log: s.log }),
    },
  ),
);

export function progressSnapshot(): ProgressData {
  const { read, log } = useProgress.getState();
  return { read, log };
}
