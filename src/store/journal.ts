import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { BookId } from '@/lib/canon';
import { dayKey, type DayKey } from '@/lib/dates';
import { uid } from '@/lib/rng';
import { appStorage, STORAGE_KEYS } from './storage';

export type EntryKind = 'reflection' | 'prayer' | 'note';
export type InputVia = 'typed' | 'voice' | 'mixed';

/** How the reading landed — optional, shown as a small mark on entries. */
export type Mood = 'grateful' | 'peaceful' | 'convicted' | 'encouraged' | 'curious' | 'heavy' | 'joyful' | 'hopeful';

export const MOODS: Array<{ id: Mood; label: string; emoji: string }> = [
  { id: 'grateful', label: 'Grateful', emoji: '🙏' },
  { id: 'peaceful', label: 'At peace', emoji: '🕊️' },
  { id: 'encouraged', label: 'Encouraged', emoji: '🌤️' },
  { id: 'hopeful', label: 'Hopeful', emoji: '🌱' },
  { id: 'joyful', label: 'Joyful', emoji: '✨' },
  { id: 'convicted', label: 'Convicted', emoji: '🔥' },
  { id: 'curious', label: 'Curious', emoji: '🔎' },
  { id: 'heavy', label: 'Heavy', emoji: '🌧️' },
];

export interface PassageRef {
  bookId: BookId;
  chapter: number;
  /** Optional verse focus within the chapter */
  verse?: number;
  endVerse?: number;
}

export interface JournalEntry {
  id: string;
  kind: EntryKind;
  /** ISO timestamps */
  createdAt: string;
  updatedAt: string;
  /** Local day the entry belongs to */
  day: DayKey;
  /** The passage being reflected on (absent for free-form notes) */
  ref?: PassageRef;
  title: string;
  body: string;
  /** The reflection prompt that was showing when this was written, if any */
  prompt?: string;
  mood?: Mood;
  tags: string[];
  via: InputVia;
  pinned: boolean;
  /** True when written as part of the daily reading */
  daily: boolean;
}

export type EntryDraft = Partial<Omit<JournalEntry, 'id' | 'createdAt' | 'updatedAt'>> & { body: string };

export interface Draft {
  title: string;
  body: string;
  mood?: Mood;
  tags: string[];
  kind: EntryKind;
  via: InputVia;
  prompt?: string;
  updatedAt: string;
}

export interface JournalData {
  entries: JournalEntry[];
  /** Autosaved unfinished compositions keyed by draftKey() */
  drafts: Record<string, Draft>;
}

export interface JournalState extends JournalData {
  add: (draft: EntryDraft) => JournalEntry;
  update: (id: string, patch: Partial<Omit<JournalEntry, 'id' | 'createdAt'>>) => void;
  remove: (id: string) => JournalEntry | undefined;
  /** Put a removed entry back (undo) */
  restore: (entry: JournalEntry) => void;
  get: (id: string) => JournalEntry | undefined;
  saveDraft: (key: string, draft: Omit<Draft, 'updatedAt'>) => void;
  clearDraft: (key: string) => void;
  reset: () => void;
  replace: (data: JournalData) => void;
}

/** Stable key for a draft: per passage, or 'free' for a note without a passage. */
export function draftKey(ref?: PassageRef): string {
  if (!ref) return 'free';
  return `${ref.bookId}.${ref.chapter}${ref.verse ? `.${ref.verse}` : ''}`;
}

export function wordCount(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

const empty = (): JournalData => ({ entries: [], drafts: {} });

export const useJournal = create<JournalState>()(
  persist(
    (set, get) => ({
      ...empty(),
      add: (draft) => {
        const now = new Date();
        const iso = now.toISOString();
        const entry: JournalEntry = {
          id: uid(),
          kind: draft.kind ?? 'reflection',
          createdAt: iso,
          updatedAt: iso,
          day: draft.day ?? dayKey(now),
          ref: draft.ref,
          title: (draft.title ?? '').trim(),
          body: draft.body.trim(),
          prompt: draft.prompt,
          mood: draft.mood,
          tags: [...new Set((draft.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean))],
          via: draft.via ?? 'typed',
          pinned: draft.pinned ?? false,
          daily: draft.daily ?? false,
        };
        set((s) => ({ entries: [entry, ...s.entries] }));
        return entry;
      },
      update: (id, patch) =>
        set((s) => ({
          entries: s.entries.map((e) =>
            e.id === id ? { ...e, ...patch, id: e.id, createdAt: e.createdAt, updatedAt: new Date().toISOString() } : e,
          ),
        })),
      remove: (id) => {
        const entry = get().entries.find((e) => e.id === id);
        if (entry) set((s) => ({ entries: s.entries.filter((e) => e.id !== id) }));
        return entry;
      },
      restore: (entry) =>
        set((s) =>
          s.entries.some((e) => e.id === entry.id)
            ? s
            : { entries: [...s.entries, entry].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) },
        ),
      get: (id) => get().entries.find((e) => e.id === id),
      saveDraft: (key, draft) =>
        set((s) => ({ drafts: { ...s.drafts, [key]: { ...draft, updatedAt: new Date().toISOString() } } })),
      clearDraft: (key) =>
        set((s) => {
          if (!(key in s.drafts)) return s;
          const drafts = { ...s.drafts };
          delete drafts[key];
          return { drafts };
        }),
      reset: () => set(empty()),
      replace: (data) => set({ entries: [...data.entries], drafts: { ...(data.drafts ?? {}) } }),
    }),
    {
      name: STORAGE_KEYS.journal,
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: (s) => ({ entries: s.entries, drafts: s.drafts }),
    },
  ),
);

export function journalSnapshot(): JournalData {
  const { entries, drafts } = useJournal.getState();
  return { entries, drafts };
}
