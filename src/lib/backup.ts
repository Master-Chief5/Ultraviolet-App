/**
 * Backup / restore of everything the user has created. All data lives only on the device,
 * so an export file is the user's safety net and their way to move between devices.
 */
import { useSettings, settingsSnapshot, type SettingsData } from '@/store/settings';
import { useProgress, progressSnapshot, type ProgressData } from '@/store/progress';
import { useDaily, dailySnapshot, type DailyData } from '@/store/daily';
import { useJournal, journalSnapshot, type JournalData } from '@/store/journal';
import { useSaved, savedSnapshot, type SavedData } from '@/store/saved';
import { parseChapterKey, TOTAL_VERSES, type ChapterKey } from './canon';
import type { ReadingLength } from './daily';
import { dayKey, isDayKey } from './dates';
import { saveTextFile } from './platform';
import { useAccount } from '@/sync/account';
import { useSyncMeta } from '@/sync/meta';

export const BACKUP_FORMAT = 'selah-backup';
export const BACKUP_VERSION = 1;

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  settings: SettingsData;
  progress: ProgressData;
  daily: DailyData;
  journal: JournalData;
  saved: SavedData;
}

export function createBackup(): BackupFile {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    settings: settingsSnapshot(),
    progress: progressSnapshot(),
    daily: dailySnapshot(),
    journal: journalSnapshot(),
    saved: savedSnapshot(),
  };
}

export function backupFileName(date = new Date()): string {
  return `selah-backup-${dayKey(date)}.json`;
}

/** Save the backup JSON: a download in the browser, the share sheet in the Android app. */
export function downloadBackup(): Promise<'saved' | 'shared' | 'cancelled'> {
  return saveTextFile(
    backupFileName(),
    JSON.stringify(createBackup(), null, 2),
    'application/json',
  );
}

export interface BackupSummary {
  chapters: number;
  entries: number;
  saved: number;
  days: number;
  exportedAt?: string;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isLength = (v: unknown): v is ReadingLength => v === 'short' || v === 'any' || v === 'long';
const drawnMap = (v: Record<string, unknown>): Partial<Record<ReadingLength, ChapterKey>> => {
  const out: Partial<Record<ReadingLength, ChapterKey>> = {};
  for (const [l, k] of Object.entries(v)) if (isLength(l) && isStr(k) && parseChapterKey(k)) out[l] = k;
  return out;
};

/** Validate and normalise untrusted JSON into a BackupFile. Throws an Error with a friendly message. */
export function parseBackup(text: string): BackupFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  if (!isObj(raw) || raw.format !== BACKUP_FORMAT)
    throw new Error('That does not look like a Selah backup file.');
  if (typeof raw.version !== 'number' || raw.version > BACKUP_VERSION) {
    throw new Error('This backup was made by a newer version of Selah.');
  }

  const progressIn = isObj(raw.progress) ? raw.progress : {};
  const read: ProgressData['read'] = {};
  if (isObj(progressIn.read)) {
    for (const [key, rec] of Object.entries(progressIn.read)) {
      if (!parseChapterKey(key) || !isObj(rec)) continue;
      const first = isStr(rec.first) ? rec.first : new Date().toISOString();
      read[key] = {
        first,
        last: isStr(rec.last) ? rec.last : first,
        count: typeof rec.count === 'number' && rec.count > 0 ? Math.floor(rec.count) : 1,
      };
    }
  }
  const log: ProgressData['log'] = [];
  if (Array.isArray(progressIn.log)) {
    for (const e of progressIn.log) {
      if (!isObj(e) || !isStr(e.key) || !parseChapterKey(e.key) || !isDayKey(e.day) || !isStr(e.at))
        continue;
      const source =
        e.source === 'daily' || e.source === 'reader' || e.source === 'manual'
          ? e.source
          : 'reader';
      log.push({ key: e.key, at: e.at, day: e.day, source });
    }
  }

  const days: DailyData['days'] = {};
  if (isObj(raw.daily) && isObj(raw.daily.days)) {
    for (const [day, e] of Object.entries(raw.daily.days)) {
      if (!isDayKey(day) || !isObj(e) || !isStr(e.key) || !parseChapterKey(e.key)) continue;
      days[day] = {
        key: e.key,
        scope: (isStr(e.scope) ? e.scope : 'whole') as DailyData['days'][string]['scope'],
        drawnAt: isStr(e.drawnAt) ? e.drawnAt : new Date().toISOString(),
        rerolls: typeof e.rerolls === 'number' ? e.rerolls : 0,
        passed: Array.isArray(e.passed) ? e.passed.filter(isStr) : [],
        completedAt: isStr(e.completedAt) ? e.completedAt : undefined,
        ...(isLength(e.length) ? { length: e.length } : {}),
        ...(isObj(e.drawn) ? { drawn: drawnMap(e.drawn) } : {}),
        ...(isStr(e.lengthAt) ? { lengthAt: e.lengthAt } : {}),
      };
    }
  }

  const entries: JournalData['entries'] = [];
  const journalIn = isObj(raw.journal) ? raw.journal : {};
  if (Array.isArray(journalIn.entries)) {
    for (const e of journalIn.entries) {
      if (!isObj(e) || !isStr(e.id) || !isStr(e.body) || !isStr(e.createdAt)) continue;
      const ref =
        isObj(e.ref) &&
        isStr(e.ref.bookId) &&
        typeof e.ref.chapter === 'number' &&
        parseChapterKey(`${e.ref.bookId}.${e.ref.chapter}`)
          ? {
              bookId: e.ref.bookId,
              chapter: e.ref.chapter,
              verse: typeof e.ref.verse === 'number' ? e.ref.verse : undefined,
              endVerse: typeof e.ref.endVerse === 'number' ? e.ref.endVerse : undefined,
            }
          : undefined;
      entries.push({
        id: e.id,
        kind: e.kind === 'prayer' || e.kind === 'note' ? e.kind : 'reflection',
        createdAt: e.createdAt,
        updatedAt: isStr(e.updatedAt) ? e.updatedAt : e.createdAt,
        day: isDayKey(e.day) ? e.day : dayKey(new Date(e.createdAt)),
        ref,
        title: isStr(e.title) ? e.title : '',
        body: e.body,
        prompt: isStr(e.prompt) ? e.prompt : undefined,
        mood: isStr(e.mood) ? (e.mood as JournalData['entries'][number]['mood']) : undefined,
        tags: Array.isArray(e.tags) ? e.tags.filter(isStr) : [],
        via: e.via === 'voice' || e.via === 'mixed' ? e.via : 'typed',
        pinned: e.pinned === true,
        daily: e.daily === true,
      });
    }
  }

  const verses: SavedData['verses'] = [];
  if (isObj(raw.saved) && Array.isArray(raw.saved.verses)) {
    for (const v of raw.saved.verses) {
      if (
        !isObj(v) ||
        !isStr(v.id) ||
        typeof v.startOrd !== 'number' ||
        typeof v.endOrd !== 'number'
      )
        continue;
      if (v.startOrd < 0 || v.endOrd >= TOTAL_VERSES || v.endOrd < v.startOrd) continue;
      verses.push({
        id: v.id,
        startOrd: v.startOrd,
        endOrd: v.endOrd,
        createdAt: isStr(v.createdAt) ? v.createdAt : new Date().toISOString(),
        color: v.color === 'rose' || v.color === 'sage' || v.color === 'sky' ? v.color : 'gold',
        note: isStr(v.note) ? v.note : undefined,
        updatedAt: isStr(v.updatedAt) ? v.updatedAt : undefined,
      });
    }
  }

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: isStr(raw.exportedAt) ? raw.exportedAt : new Date().toISOString(),
    settings: (isObj(raw.settings) ? raw.settings : {}) as unknown as SettingsData,
    progress: { read, log },
    daily: { days },
    journal: { entries, drafts: {} },
    saved: { verses },
  };
}

export function summarizeBackup(b: BackupFile): BackupSummary {
  return {
    chapters: Object.keys(b.progress.read).length,
    entries: b.journal.entries.length,
    saved: b.saved.verses.length,
    days: Object.keys(b.daily.days).length,
    exportedAt: b.exportedAt,
  };
}

/**
 * Apply a backup.
 *  - 'replace': the device ends up exactly like the backup.
 *  - 'merge':   union of both — nothing on this device is lost (settings are kept as they are).
 */
export function restoreBackup(b: BackupFile, mode: 'replace' | 'merge'): BackupSummary {
  if (mode === 'replace') {
    const current = settingsSnapshot();
    const s = b.settings as Partial<SettingsData>;
    useSettings.getState().update({
      ...current,
      ...s,
      reminder: { ...current.reminder, ...(s.reminder ?? {}), push: current.reminder.push },
      onboarded: true,
    });
    useProgress.getState().replace(b.progress);
    useDaily.getState().replace(b.daily);
    useJournal.getState().replace(b.journal);
    useSaved.getState().replace(b.saved);
    return summarizeBackup(b);
  }

  // merge
  const p = progressSnapshot();
  const read = { ...p.read };
  for (const [key, rec] of Object.entries(b.progress.read)) {
    const mine = read[key];
    read[key] = mine
      ? {
          first: mine.first < rec.first ? mine.first : rec.first,
          last: mine.last > rec.last ? mine.last : rec.last,
          count: Math.max(mine.count, rec.count),
        }
      : rec;
  }
  const seen = new Set(p.log.map((e) => `${e.key}|${e.day}|${e.source}`));
  const log = [...p.log];
  for (const e of b.progress.log) {
    const id = `${e.key}|${e.day}|${e.source}`;
    if (!seen.has(id)) {
      seen.add(id);
      log.push(e);
    }
  }
  log.sort((a, z) => a.at.localeCompare(z.at));
  useProgress.getState().replace({ read, log });

  const d = dailySnapshot();
  useDaily.getState().replace({ days: { ...b.daily.days, ...d.days } });

  const j = journalSnapshot();
  const ids = new Set(j.entries.map((e) => e.id));
  const entries = [...j.entries, ...b.journal.entries.filter((e) => !ids.has(e.id))].sort((a, z) =>
    z.createdAt.localeCompare(a.createdAt),
  );
  useJournal.getState().replace({ entries, drafts: j.drafts });

  const sv = savedSnapshot();
  const have = new Set(sv.verses.map((v) => `${v.startOrd}-${v.endOrd}`));
  const verses = [
    ...sv.verses,
    ...b.saved.verses.filter((v) => !have.has(`${v.startOrd}-${v.endOrd}`)),
  ].sort((a, z) => z.createdAt.localeCompare(a.createdAt));
  useSaved.getState().replace({ verses });

  return {
    chapters: Object.keys(read).length,
    entries: entries.length,
    saved: verses.length,
    days: Object.keys({ ...b.daily.days, ...d.days }).length,
    exportedAt: b.exportedAt,
  };
}

/**
 * Erase everything on this device (keeps nothing). Signs out of sync first — otherwise the next
 * sync would bring everything back — and forgets the sync bookkeeping afterwards, so the erase
 * is not recorded as deletions. The cloud copy is left alone ("Delete cloud copy" is separate).
 */
export function eraseAll(): void {
  useAccount.getState().signOutLocal(null);
  useProgress.getState().reset();
  useDaily.getState().reset();
  useJournal.getState().reset();
  useSaved.getState().reset();
  useSettings.getState().reset();
  useSyncMeta.getState().reset();
}
