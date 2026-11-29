/**
 * The sync document and its merge. Pure: no stores, no I/O.
 *
 * mergeDocs is commutative, associative and idempotent (on normalised documents), so every device
 * converges on the same document whatever order merges happen in:
 *  - journal & saved: per id the newest copy (updatedAt, else createdAt) wins; a tombstone newer
 *    than the copy removes it; tombstones merge by max.
 *  - progress.read: union per chapter (earliest first, latest last, max count); "unread" marks
 *    merge by max, and a mark newer than a record's last read hides that record and its manual
 *    log events on the device (visibleProgress). progress.log: union by key|day|source (earliest
 *    kept), sorted by time.
 *  - daily.days: completed beats uncompleted (earlier completion if both), then more rerolls, then
 *    the earlier draw, then the later switch of length; the winner's length and per-length cache
 *    travel with it; passed lists are united.
 *  - settings: whole-object last-write-wins by updatedAt; "since" is the earliest.
 */
import type { ChapterKey } from '@/lib/canon';
import type { DayKey } from '@/lib/dates';
import type { DailyEntry } from '@/store/daily';
import type { JournalEntry } from '@/store/journal';
import type { ReadEvent, ReadRecord } from '@/store/progress';
import type { SavedVerse } from '@/store/saved';
import type { ReminderSettings, SettingsData } from '@/store/settings';

export const SYNC_SCHEMA = 1;

/** Settings that travel between devices (onboarded and the push flag stay on the device). */
export type SyncedSettings = Omit<SettingsData, 'onboarded' | 'reminder'> & { reminder: Omit<ReminderSettings, 'push'> };

export type Tombstones = Record<string, string>;

export interface SyncDoc {
  schema: number;
  settings: { data: SyncedSettings | null; updatedAt: string };
  progress: { read: Record<ChapterKey, ReadRecord>; log: ReadEvent[]; unread: Tombstones };
  daily: { days: Record<DayKey, DailyEntry> };
  journal: { entries: JournalEntry[]; deleted: Tombstones };
  saved: { verses: SavedVerse[]; deleted: Tombstones };
}

export function emptyDoc(): SyncDoc {
  return {
    schema: SYNC_SCHEMA,
    settings: { data: null, updatedAt: '' },
    progress: { read: {}, log: [], unread: {} },
    daily: { days: {} },
    journal: { entries: [], deleted: {} },
    saved: { verses: [], deleted: {} },
  };
}

export function syncedSettings(s: SettingsData): SyncedSettings {
  const { onboarded: _o, reminder, ...rest } = s;
  const { push: _p, ...r } = reminder;
  return { ...rest, reminder: r };
}

/** JSON with sorted keys (undefined dropped), for equality and deterministic tie-breaks. */
export function stable(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? 'null' : stable(x))).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
    .join(',')}}`;
}

export const sameDoc = (a: unknown, b: unknown): boolean => stable(a) === stable(b);

const maxStr = (a: string, b: string) => (a > b ? a : b);
const minStr = (a: string, b: string) => (a < b ? a : b);

/** Newer by timestamp, then by content (so ties resolve the same everywhere). */
function newer<T>(a: T, b: T, ts: (x: T) => string): T {
  const ta = ts(a);
  const tb = ts(b);
  if (ta !== tb) return ta > tb ? a : b;
  return stable(a) >= stable(b) ? a : b;
}

function mergeTombs(a: Tombstones = {}, b: Tombstones = {}): Tombstones {
  const out: Tombstones = { ...a };
  for (const [k, t] of Object.entries(b)) out[k] = out[k] ? maxStr(out[k], t) : t;
  return out;
}

function mergeById<T extends { id: string; createdAt: string }>(
  a: T[],
  b: T[],
  deleted: Tombstones,
  ts: (x: T) => string,
): T[] {
  const byId = new Map<string, T>();
  for (const x of [...a, ...b]) {
    const have = byId.get(x.id);
    byId.set(x.id, have ? newer(have, x, ts) : x);
  }
  return [...byId.values()]
    .filter((x) => !(deleted[x.id] && deleted[x.id] > ts(x)))
    .sort((x, y) => (x.createdAt !== y.createdAt ? (x.createdAt < y.createdAt ? 1 : -1) : x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
}

const logId = (e: ReadEvent) => `${e.key}|${e.day}|${e.source}`;

function mergeProgress(a: SyncDoc['progress'], b: SyncDoc['progress']): SyncDoc['progress'] {
  const read: Record<ChapterKey, ReadRecord> = { ...a.read };
  for (const [k, r] of Object.entries(b.read)) {
    const m = read[k];
    read[k] = m ? { first: minStr(m.first, r.first), last: maxStr(m.last, r.last), count: Math.max(m.count, r.count) } : r;
  }
  const events = new Map<string, ReadEvent>();
  for (const e of [...a.log, ...b.log]) {
    const id = logId(e);
    const have = events.get(id);
    events.set(id, !have || e.at < have.at || (e.at === have.at && stable(e) < stable(have)) ? e : have);
  }
  const log = [...events.values()].sort((x, y) => (x.at !== y.at ? (x.at < y.at ? -1 : 1) : logId(x) < logId(y) ? -1 : 1));
  return { read, log, unread: mergeTombs(a.unread, b.unread) };
}

/**
 * What the device shows: a chapter whose "unread" mark is newer than its last read is removed,
 * with its manual log events; an older mark is dropped. (The document itself keeps the plain
 * union, which is what keeps the merge associative.)
 */
export function visibleProgress(p: SyncDoc['progress']): SyncDoc['progress'] {
  const read = { ...p.read };
  const unread: Tombstones = {};
  const removed = new Set<string>();
  for (const [k, t] of Object.entries(p.unread)) {
    if (!read[k]) unread[k] = t;
    else if (t > read[k].last) {
      delete read[k];
      removed.add(k);
      unread[k] = t;
    }
  }
  return { read, log: removed.size ? p.log.filter((e) => !(removed.has(e.key) && e.source === 'manual')) : p.log, unread };
}

function dayKeyOf(e: DailyEntry): string {
  // Lexicographic rank: completed first, then earlier completion, more rerolls, earlier draw.
  return [e.completedAt ? `0${e.completedAt}` : '1', String(999 - Math.min(999, e.rerolls)).padStart(3, '0'), e.drawnAt].join('|');
}

function mergeDays(a: SyncDoc['daily']['days'], b: SyncDoc['daily']['days']): SyncDoc['daily']['days'] {
  const out: SyncDoc['daily']['days'] = {};
  for (const day of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[day];
    const y = b[day];
    if (!x || !y) {
      const only = (x ?? y)!;
      out[day] = { ...only, passed: [...new Set(only.passed)].sort() };
      continue;
    }
    const kx = dayKeyOf(x);
    const ky = dayKeyOf(y);
    let win: DailyEntry;
    const lx = x.lengthAt ?? '';
    const ly = y.lengthAt ?? '';
    if (kx !== ky) win = kx < ky ? x : y;
    else if (lx !== ly) win = lx > ly ? x : y;
    else win = stable({ ...x, passed: [] }) <= stable({ ...y, passed: [] }) ? x : y;
    out[day] = { ...win, passed: [...new Set([...x.passed, ...y.passed])].sort() };
  }
  return out;
}

function mergeSettings(a: SyncDoc['settings'], b: SyncDoc['settings']): SyncDoc['settings'] {
  if (!a.data) return b;
  if (!b.data) return a;
  const win = newer(a, b, (s) => s.updatedAt);
  return { ...win, data: { ...win.data!, since: minStr(a.data.since, b.data.since) } };
}

const savedTs = (v: SavedVerse) => v.updatedAt ?? v.createdAt;

export function mergeDocs(a: SyncDoc, b: SyncDoc): SyncDoc {
  const journalDeleted = mergeTombs(a.journal.deleted, b.journal.deleted);
  const savedDeleted = mergeTombs(a.saved.deleted, b.saved.deleted);
  return {
    schema: SYNC_SCHEMA,
    settings: mergeSettings(a.settings, b.settings),
    progress: mergeProgress(a.progress, b.progress),
    daily: { days: mergeDays(a.daily.days, b.daily.days) },
    journal: { entries: mergeById(a.journal.entries, b.journal.entries, journalDeleted, (e) => e.updatedAt), deleted: journalDeleted },
    saved: { verses: mergeById(a.saved.verses, b.saved.verses, savedDeleted, savedTs), deleted: savedDeleted },
  };
}

/** The canonical form of a document (sorted, tombstones applied). */
export const normalizeDoc = (d: SyncDoc): SyncDoc => mergeDocs(d, emptyDoc());

/** Fills in missing sections of a document from the server (tolerant of older shapes). */
export function coerceDoc(raw: unknown): SyncDoc | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<SyncDoc>;
  if (typeof r.schema !== 'number' || r.schema > SYNC_SCHEMA) return null;
  const e = emptyDoc();
  return {
    schema: SYNC_SCHEMA,
    settings: { data: r.settings?.data ?? null, updatedAt: r.settings?.updatedAt ?? '' },
    progress: { read: r.progress?.read ?? {}, log: r.progress?.log ?? [], unread: r.progress?.unread ?? {} },
    daily: { days: r.daily?.days ?? e.daily.days },
    journal: { entries: r.journal?.entries ?? [], deleted: r.journal?.deleted ?? {} },
    saved: { verses: r.saved?.verses ?? [], deleted: r.saved?.deleted ?? {} },
  };
}

export const hasData = (d: SyncDoc): boolean =>
  d.journal.entries.length > 0 || d.saved.verses.length > 0 || Object.keys(d.progress.read).length > 0 || Object.keys(d.daily.days).length > 0;

export interface Arrived {
  entries: number;
  saved: number;
  chapters: number;
}

/** What the merged document has that the local one did not. */
export function arrivedFrom(local: SyncDoc, merged: SyncDoc): Arrived {
  const ids = new Set(local.journal.entries.map((e) => e.id));
  const vids = new Set(local.saved.verses.map((v) => v.id));
  return {
    entries: merged.journal.entries.filter((e) => !ids.has(e.id)).length,
    saved: merged.saved.verses.filter((v) => !vids.has(v.id)).length,
    chapters: Object.keys(visibleProgress(merged.progress).read).filter((k) => !local.progress.read[k]).length,
  };
}

/**
 * Drop tombstones older than `days`, together with whatever they still hide (done on the device
 * after merging, never inside the merge itself).
 */
export function compactDoc(d: SyncDoc, now: Date, days = 180): SyncDoc {
  const cutoff = new Date(now.getTime() - days * 86_400_000).toISOString();
  const keep = (t: Tombstones) => Object.fromEntries(Object.entries(t).filter(([, v]) => v >= cutoff));
  const oldUnread = Object.entries(d.progress.unread).filter(([, v]) => v < cutoff);
  let progress = d.progress;
  if (oldUnread.length) {
    const vis = visibleProgress({ ...d.progress, unread: Object.fromEntries(oldUnread) });
    progress = { read: vis.read, log: vis.log, unread: keep(d.progress.unread) };
  }
  return {
    ...d,
    progress,
    journal: { ...d.journal, deleted: keep(d.journal.deleted) },
    saved: { ...d.saved, deleted: keep(d.saved.deleted) },
  };
}
