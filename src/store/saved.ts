import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { uid } from '@/lib/rng';
import { appStorage, STORAGE_KEYS } from './storage';

export type SavedColor = 'gold' | 'rose' | 'sage' | 'sky';

/** A treasured verse or passage (inclusive global verse-ordinal range). */
export interface SavedVerse {
  id: string;
  startOrd: number;
  endOrd: number;
  createdAt: string;
  color: SavedColor;
  note?: string;
  /** ISO timestamp of the last edit (colour or note); absent until edited */
  updatedAt?: string;
}

export interface SavedData {
  verses: SavedVerse[];
}

export interface SavedState extends SavedData {
  /** Save the passage, or remove it when the exact same range is already saved. Returns true when now saved. */
  toggle: (startOrd: number, endOrd?: number, color?: SavedColor) => boolean;
  add: (startOrd: number, endOrd?: number, color?: SavedColor, note?: string) => SavedVerse;
  update: (id: string, patch: Partial<Pick<SavedVerse, 'color' | 'note'>>) => void;
  remove: (id: string) => SavedVerse | undefined;
  restore: (v: SavedVerse) => void;
  /** The saved item covering a verse ordinal, if any */
  find: (ord: number) => SavedVerse | undefined;
  reset: () => void;
  replace: (data: SavedData) => void;
}

export const useSaved = create<SavedState>()(
  persist(
    (set, get) => ({
      verses: [],
      toggle: (startOrd, endOrd = startOrd, color = 'gold') => {
        const existing = get().verses.find((v) => v.startOrd === startOrd && v.endOrd === endOrd);
        if (existing) {
          set((s) => ({ verses: s.verses.filter((v) => v.id !== existing.id) }));
          return false;
        }
        get().add(startOrd, endOrd, color);
        return true;
      },
      add: (startOrd, endOrd = startOrd, color = 'gold', note) => {
        const v: SavedVerse = { id: uid(), startOrd, endOrd, createdAt: new Date().toISOString(), color, note };
        set((s) => ({ verses: [v, ...s.verses] }));
        return v;
      },
      update: (id, patch) =>
        set((s) => ({ verses: s.verses.map((v) => (v.id === id ? { ...v, ...patch, updatedAt: new Date().toISOString() } : v)) })),
      remove: (id) => {
        const v = get().verses.find((x) => x.id === id);
        if (v) set((s) => ({ verses: s.verses.filter((x) => x.id !== id) }));
        return v;
      },
      restore: (v) =>
        set((s) =>
          s.verses.some((x) => x.id === v.id)
            ? s
            : { verses: [...s.verses, v].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) },
        ),
      find: (ord) => get().verses.find((v) => ord >= v.startOrd && ord <= v.endOrd),
      reset: () => set({ verses: [] }),
      replace: (data) => set({ verses: [...data.verses] }),
    }),
    {
      name: STORAGE_KEYS.saved,
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: (s) => ({ verses: s.verses }),
    },
  ),
);

export function savedSnapshot(): SavedData {
  return { verses: useSaved.getState().verses };
}
