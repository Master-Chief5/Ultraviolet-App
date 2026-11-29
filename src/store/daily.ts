import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { ChapterKey } from '@/lib/canon';
import { addDays, todayKey, type DayKey } from '@/lib/dates';
import { drawChapter, MAX_REROLLS_PER_DAY, type ReadingLength, type ReadingScope } from '@/lib/daily';
import { appStorage, STORAGE_KEYS } from './storage';
import { useProgress } from './progress';
import { useSettings } from './settings';

export interface DailyEntry {
  /** The chapter drawn for this day */
  key: ChapterKey;
  scope: ReadingScope;
  /** ISO timestamp of the (latest) draw */
  drawnAt: string;
  /** How many times "draw another" was used */
  rerolls: number;
  /** Chapters drawn and passed over today */
  passed: ChapterKey[];
  /** ISO timestamp when the reading was completed */
  completedAt?: string;
  /** Length the current chapter was drawn for (absent = 'any', as in older entries) */
  length?: ReadingLength;
  /** Chapter drawn for each length today, so switching back returns the same passage */
  drawn?: Partial<Record<ReadingLength, ChapterKey>>;
  /** ISO timestamp of the latest switch of length (sync: the later switch wins a tie) */
  lengthAt?: string;
}

export interface DailyData {
  days: Record<DayKey, DailyEntry>;
}

export interface DailyState extends DailyData {
  /** Return today's entry, drawing it if needed. Idempotent. */
  ensureToday: (day?: DayKey) => DailyEntry;
  /** Draw a different chapter for today (limited). Returns undefined when no rerolls are left or it is completed. */
  reroll: (day?: DayKey) => DailyEntry | undefined;
  /** Mark today's reading complete (also records the chapter in the progress store). */
  complete: (day?: DayKey) => void;
  /** Set the preferred length and, unless today is complete, switch today's chapter to it (free; cached per length). */
  setLength: (length: ReadingLength, day?: DayKey) => DailyEntry | undefined;
  rerollsLeft: (day?: DayKey) => number;
  reset: () => void;
  replace: (data: DailyData) => void;
}

function recentKeys(days: Record<DayKey, DailyEntry>, day: DayKey, n = 14): ChapterKey[] {
  const out: ChapterKey[] = [];
  for (let i = 1; i <= n; i++) {
    const e = days[addDays(day, -i)];
    if (e) out.push(e.key);
  }
  return out;
}

/** Today's other drawn chapters, kept out of a new draw so each length shows its own passage. */
function otherDrawn(e: DailyEntry, except: ReadingLength): ChapterKey[] {
  return Object.entries(e.drawn ?? {})
    .filter(([l, k]) => l !== except && k)
    .map(([, k]) => k as ChapterKey);
}

function lastReadMap(): Record<ChapterKey, string> {
  const read = useProgress.getState().read;
  const out: Record<ChapterKey, string> = {};
  for (const k in read) out[k] = read[k].last;
  return out;
}

export const useDaily = create<DailyState>()(
  persist(
    (set, get) => ({
      days: {},
      ensureToday: (day = todayKey()) => {
        const existing = get().days[day];
        if (existing) return existing;
        const { seed, scope, readingLength: length } = useSettings.getState();
        const key = drawChapter({
          seed,
          day,
          scope,
          length,
          read: useProgress.getState().read,
          avoid: recentKeys(get().days, day),
          lastRead: lastReadMap(),
        });
        const entry: DailyEntry = {
          key,
          scope,
          drawnAt: new Date().toISOString(),
          rerolls: 0,
          passed: [],
          length,
          drawn: { [length]: key },
        };
        set((s) => ({ days: { ...s.days, [day]: entry } }));
        return entry;
      },
      reroll: (day = todayKey()) => {
        const current = get().days[day] ?? get().ensureToday(day);
        if (current.completedAt || current.rerolls >= MAX_REROLLS_PER_DAY) return undefined;
        const { seed, scope } = useSettings.getState();
        const length = current.length ?? 'any';
        const passed = [...current.passed, current.key];
        const key = drawChapter({
          seed,
          day,
          scope,
          length,
          read: useProgress.getState().read,
          attempt: current.rerolls + 1,
          avoid: [...passed, ...otherDrawn(current, length), ...recentKeys(get().days, day)],
          lastRead: lastReadMap(),
        });
        const entry: DailyEntry = {
          ...current,
          key,
          scope,
          drawnAt: new Date().toISOString(),
          rerolls: current.rerolls + 1,
          passed,
          length,
          drawn: { ...current.drawn, [length]: key },
        };
        set((s) => ({ days: { ...s.days, [day]: entry } }));
        return entry;
      },
      complete: (day = todayKey()) => {
        const entry = get().days[day];
        if (!entry) return;
        const now = new Date();
        useProgress.getState().markRead(entry.key, 'daily', now);
        if (entry.completedAt) return;
        set((s) => ({ days: { ...s.days, [day]: { ...entry, completedAt: now.toISOString() } } }));
      },
      setLength: (length, day = todayKey()) => {
        useSettings.getState().update({ readingLength: length });
        const current = get().days[day] ?? get().ensureToday(day);
        const was = current.length ?? 'any';
        if (current.completedAt || was === length) return current;
        let key = current.drawn?.[length];
        if (!key) {
          const { seed } = useSettings.getState();
          key = drawChapter({
            seed,
            day,
            scope: current.scope,
            length,
            read: useProgress.getState().read,
            attempt: current.rerolls,
            avoid: [...current.passed, current.key, ...otherDrawn(current, length), ...recentKeys(get().days, day)],
            lastRead: lastReadMap(),
          });
        }
        const entry: DailyEntry = {
          ...current,
          key,
          length,
          drawn: { ...current.drawn, [was]: current.key, [length]: key },
          lengthAt: new Date().toISOString(),
        };
        set((s) => ({ days: { ...s.days, [day]: entry } }));
        return entry;
      },
      rerollsLeft: (day = todayKey()) => {
        const e = get().days[day];
        if (e?.completedAt) return 0;
        return Math.max(0, MAX_REROLLS_PER_DAY - (e?.rerolls ?? 0));
      },
      reset: () => set({ days: {} }),
      replace: (data) => set({ days: { ...data.days } }),
    }),
    {
      name: STORAGE_KEYS.daily,
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: (s) => ({ days: s.days }),
    },
  ),
);

export function dailySnapshot(): DailyData {
  return { days: useDaily.getState().days };
}
