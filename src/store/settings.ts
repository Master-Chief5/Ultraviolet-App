import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { TranslationId } from '@/lib/bible';
import type { ReadingLength, ReadingScope } from '@/lib/daily';
import { randomSeed } from '@/lib/rng';
import { appStorage, STORAGE_KEYS } from './storage';

export type ScenePref = 'auto' | 'dawn' | 'day' | 'dusk' | 'night';
export type MotionPref = 'system' | 'full' | 'reduced';
export type ReaderFont = 'serif' | 'sans';

export interface ReminderSettings {
  /** Master switch for the daily reminder */
  enabled: boolean;
  /** Local time "HH:MM" (24h) */
  time: string;
  /** True once this device has an active server push subscription */
  push: boolean;
  /** Also nudge in the evening if today's reading is still unread */
  eveningNudge: boolean;
}

export interface SettingsData {
  /** Completed the welcome flow */
  onboarded: boolean;
  /** First name, optional — used in greetings */
  name: string;
  translation: TranslationId;
  /** Pool the daily reading is drawn from */
  scope: ReadingScope;
  /** Preferred length of the daily chapter */
  readingLength: ReadingLength;
  /** Reader typography */
  readerScale: number; // 0.85 – 1.6
  readerLeading: number; // 1.5 – 2.1
  readerFont: ReaderFont;
  verseNumbers: boolean;
  /** Backdrop */
  scene: ScenePref;
  motion: MotionPref;
  grain: boolean;
  haptics: boolean;
  /** Meaning-based search (downloads the embedding pack on first use) */
  semanticSearch: boolean;
  /** BCP-47 language for voice typing; '' = browser default */
  speechLang: string;
  reminder: ReminderSettings;
  /** Per-install seed for the daily draw */
  seed: number;
  /** ISO timestamp of first launch */
  since: string;
}

export interface SettingsState extends SettingsData {
  update: (patch: Partial<SettingsData>) => void;
  updateReminder: (patch: Partial<ReminderSettings>) => void;
  reset: () => void;
}

export const READER_SCALE_MIN = 0.85;
export const READER_SCALE_MAX = 1.6;

export function defaultSettings(): SettingsData {
  return {
    onboarded: false,
    name: '',
    translation: 'bsb',
    scope: 'whole',
    readingLength: 'any',
    readerScale: 1,
    readerLeading: 1.75,
    readerFont: 'serif',
    verseNumbers: true,
    scene: 'auto',
    motion: 'system',
    grain: true,
    haptics: true,
    semanticSearch: true,
    speechLang: '',
    reminder: { enabled: false, time: '07:30', push: false, eveningNudge: false },
    seed: randomSeed(),
    since: new Date().toISOString(),
  };
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      ...defaultSettings(),
      update: (patch) => set(patch),
      updateReminder: (patch) => set((s) => ({ reminder: { ...s.reminder, ...patch } })),
      reset: () => set({ ...defaultSettings() }),
    }),
    {
      name: STORAGE_KEYS.settings,
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: ({ update: _u, updateReminder: _r, reset: _x, ...data }) => data,
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<SettingsData>;
        return { ...current, ...p, reminder: { ...current.reminder, ...(p.reminder ?? {}) } };
      },
    },
  ),
);

/** Snapshot of just the data fields (for backup/export). */
export function settingsSnapshot(): SettingsData {
  const { update: _u, updateReminder: _r, reset: _x, ...data } = useSettings.getState();
  return data;
}
