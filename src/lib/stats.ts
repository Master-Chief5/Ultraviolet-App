/**
 * Derived reading statistics: how much of the Bible has been read, streaks, the activity
 * calendar and pace. Pure functions over the progress store's data so they are easy to test
 * and to memoise (pass the same `read` / `log` objects → compute once with useMemo).
 */
import {
  BOOKS,
  GROUPS,
  TOTAL_CHAPTERS,
  TOTAL_VERSES,
  chapterKey,
  type Book,
  type BookGroup,
  type ChapterKey,
  type Testament,
} from './canon';
import { addDays, diffDays, todayKey, type DayKey } from './dates';

type ReadMap = Record<ChapterKey, unknown>;

export interface Tally {
  chaptersRead: number;
  chaptersTotal: number;
  versesRead: number;
  versesTotal: number;
  /** Verse-weighted fraction 0..1 (the honest measure of "how much of the Bible") */
  fraction: number;
  /** Chapter-count fraction 0..1 */
  chapterFraction: number;
}

export interface BookProgress extends Tally {
  book: Book;
  complete: boolean;
  /** read flags per chapter (index 0 = chapter 1) */
  chapters: boolean[];
}

export interface ProgressSummary extends Tally {
  booksStarted: number;
  booksCompleted: number;
  books: BookProgress[];
  testaments: Record<Testament, Tally>;
  groups: Array<Tally & { id: BookGroup; name: string; testament: Testament }>;
}

function tally(chaptersRead: number, chaptersTotal: number, versesRead: number, versesTotal: number): Tally {
  return {
    chaptersRead,
    chaptersTotal,
    versesRead,
    versesTotal,
    fraction: versesTotal ? versesRead / versesTotal : 0,
    chapterFraction: chaptersTotal ? chaptersRead / chaptersTotal : 0,
  };
}

function sum(items: Tally[]): Tally {
  return tally(
    items.reduce((a, t) => a + t.chaptersRead, 0),
    items.reduce((a, t) => a + t.chaptersTotal, 0),
    items.reduce((a, t) => a + t.versesRead, 0),
    items.reduce((a, t) => a + t.versesTotal, 0),
  );
}

export function bookProgress(book: Book, read: ReadMap): BookProgress {
  let chaptersRead = 0;
  let versesRead = 0;
  const chapters = book.verses.map((count, i) => {
    const done = Object.prototype.hasOwnProperty.call(read, chapterKey(book.id, i + 1));
    if (done) {
      chaptersRead++;
      versesRead += count;
    }
    return done;
  });
  return {
    book,
    chapters,
    complete: chaptersRead === book.chapterCount,
    ...tally(chaptersRead, book.chapterCount, versesRead, book.verseCount),
  };
}

export function summarize(read: ReadMap): ProgressSummary {
  const books = BOOKS.map((b) => bookProgress(b, read));
  const total = sum(books);
  return {
    ...tally(total.chaptersRead, TOTAL_CHAPTERS, total.versesRead, TOTAL_VERSES),
    booksStarted: books.filter((b) => b.chaptersRead > 0).length,
    booksCompleted: books.filter((b) => b.complete).length,
    books,
    testaments: {
      OT: sum(books.filter((b) => b.book.testament === 'OT')),
      NT: sum(books.filter((b) => b.book.testament === 'NT')),
    },
    groups: GROUPS.map((g) => ({
      id: g.id,
      name: g.name,
      testament: g.testament,
      ...sum(books.filter((b) => b.book.group === g.id)),
    })),
  };
}

/** "12.4%" style; shows one decimal below 10%, and never rounds a non-zero value down to 0. */
export function formatPercent(fraction: number): string {
  const pct = fraction * 100;
  if (pct <= 0) return '0%';
  if (pct >= 100) return '100%';
  if (pct < 0.1) return '<0.1%';
  if (pct < 10) return `${pct.toFixed(1)}%`;
  if (pct > 99) return `${Math.min(99.9, pct).toFixed(1)}%`;
  return `${Math.round(pct)}%`;
}

// ───────────────────────────── streaks & activity ─────────────────────────────

interface LogEvent {
  key: ChapterKey;
  day: DayKey;
  at: string;
  source: string;
}

/** Days with at least one real reading session (manual tick-offs do not count) → chapters read that day. */
export function activityByDay(log: readonly LogEvent[]): Map<DayKey, number> {
  const map = new Map<DayKey, number>();
  for (const e of log) {
    if (e.source === 'manual') continue;
    map.set(e.day, (map.get(e.day) ?? 0) + 1);
  }
  return map;
}

export interface StreakInfo {
  /** Consecutive days ending today (or yesterday, if today is still open) */
  current: number;
  longest: number;
  /** Read something today */
  today: boolean;
  /** True when the streak is alive only because of yesterday — read today to keep it */
  atRisk: boolean;
  totalDays: number;
  lastDay?: DayKey;
}

export function streaks(log: readonly LogEvent[], today: DayKey = todayKey()): StreakInfo {
  const active = activityByDay(log);
  const days = [...active.keys()].sort();
  if (!days.length) return { current: 0, longest: 0, today: false, atRisk: false, totalDays: 0 };
  let longest = 1;
  let run = 1;
  for (let i = 1; i < days.length; i++) {
    run = diffDays(days[i - 1], days[i]) === 1 ? run + 1 : 1;
    if (run > longest) longest = run;
  }
  const readToday = active.has(today);
  let cursor = readToday ? today : addDays(today, -1);
  let current = 0;
  while (active.has(cursor)) {
    current++;
    cursor = addDays(cursor, -1);
  }
  return {
    current,
    longest: Math.max(longest, current),
    today: readToday,
    atRisk: !readToday && current > 0,
    totalDays: days.length,
    lastDay: days[days.length - 1],
  };
}

export interface Pace {
  /** Average chapters per day over the window (counting every chapter newly read, any source except manual) */
  chaptersPerDay: number;
  /** Days of history actually used */
  windowDays: number;
  /** Estimated days until every chapter is read at this pace; undefined when pace is 0 */
  daysToFinish?: number;
  /** Estimated finish date */
  finishDay?: DayKey;
}

export function pace(log: readonly LogEvent[], chaptersRead: number, today: DayKey = todayKey(), window = 30): Pace {
  const sessions = log.filter((e) => e.source !== 'manual');
  if (!sessions.length) return { chaptersPerDay: 0, windowDays: 0 };
  const firstDay = sessions.reduce((min, e) => (e.day < min ? e.day : min), sessions[0].day);
  const windowDays = Math.max(1, Math.min(window, diffDays(firstDay, today) + 1));
  const from = addDays(today, -(windowDays - 1));
  const recent = sessions.filter((e) => e.day >= from && e.day <= today).length;
  const chaptersPerDay = recent / windowDays;
  const remaining = TOTAL_CHAPTERS - chaptersRead;
  if (chaptersPerDay <= 0 || remaining <= 0) return { chaptersPerDay, windowDays };
  const daysToFinish = Math.ceil(remaining / chaptersPerDay);
  return { chaptersPerDay, windowDays, daysToFinish, finishDay: addDays(today, daysToFinish) };
}

/** Milestones for gentle encouragement (fractions of the whole Bible by verses). */
export const MILESTONES = [0.01, 0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 1] as const;

/** The next milestone above the current fraction, if any. */
export function nextMilestone(fraction: number): number | undefined {
  return MILESTONES.find((m) => m > fraction + 1e-9);
}
