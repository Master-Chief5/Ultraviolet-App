/**
 * Words and small sums for the Journey screen: the line of encouragement, the pace in plain
 * language, the projected finish, the streak line and the next-milestone numbers. Pure functions.
 */
import { TOTAL_VERSES } from '@/lib/canon';
import { parseDayKey, type DayKey } from '@/lib/dates';
import { nextMilestone, type Pace, type StreakInfo } from '@/lib/stats';

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** One warm line under the ring. It changes with progress and never scolds. */
export function encouragement(fraction: number, chaptersRead: number): string {
  if (chaptersRead <= 0) return 'Nothing is lit yet. Today is a good day to begin.';
  if (fraction >= 1) return 'Every chapter read. Begin again whenever you like.';
  if (chaptersRead === 1) return 'The first light is lit.';
  if (fraction < 0.01) return 'A few lights in a wide field. That is how it starts.';
  if (fraction < 0.05) return 'A beginning worth keeping.';
  if (fraction < 0.1) return 'Chapter by chapter, the field is filling with light.';
  if (fraction < 0.25) return 'You are finding your stride. Keep it unhurried.';
  if (fraction < 0.5) return 'A good part of the way, and still walking.';
  if (fraction < 0.75) return 'More than half of it is part of you now.';
  if (fraction < 0.9) return 'Most of the field is lit. Take your time with the rest.';
  return 'The last stretch. There is no need to rush it.';
}

/** "1.4 chapters a day", "about 3 chapters a week", "about 2 chapters a month". */
export function formatPace(chaptersPerDay: number): string {
  if (!Number.isFinite(chaptersPerDay) || chaptersPerDay <= 0) return 'No pace yet';
  if (chaptersPerDay >= 1) {
    const n = Math.round(chaptersPerDay * 10) / 10;
    const text = Number.isInteger(n) ? String(n) : n.toFixed(1);
    return `${text} ${plural(n, 'chapter', 'chapters')} a day`;
  }
  const perWeek = Math.round(chaptersPerDay * 7);
  if (perWeek >= 7) return '1 chapter a day';
  if (perWeek >= 1) return `About ${perWeek} ${plural(perWeek, 'chapter', 'chapters')} a week`;
  const perMonth = Math.round(chaptersPerDay * 30);
  if (perMonth >= 1) return `About ${perMonth} ${plural(perMonth, 'chapter', 'chapters')} a month`;
  return 'Less than a chapter a month';
}

/** "14 March 2029" in the device's own order. */
export function formatFinishDate(day: DayKey, locale?: string): string {
  return parseDayKey(day).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
}

export type ProjectionKind = 'none' | 'done' | 'date' | 'distant';

export interface Projection {
  kind: ProjectionKind;
  text: string;
}

/** Beyond this the date is so far off that naming it helps no one. */
const DISTANT_DAYS = 365 * 12;

/** The projected finish in one sentence; calm about zero pace, far horizons and completion. */
export function projection(pace: Pace, complete: boolean, locale?: string): Projection {
  if (complete) return { kind: 'done', text: 'You have read the whole Bible. Every reading from here is a return.' };
  if (!pace.finishDay || !pace.daysToFinish || pace.chaptersPerDay <= 0) {
    return {
      kind: 'none',
      text:
        pace.windowDays > 0
          ? 'No readings in the last few weeks. A pace will appear when you read again.'
          : 'Read in the app for a few days and a pace will appear here.',
    };
  }
  if (pace.daysToFinish > DISTANT_DAYS) {
    return { kind: 'distant', text: 'At this pace the whole Bible is many years away. There is no hurry.' };
  }
  return {
    kind: 'date',
    text: `At this pace you will have read the whole Bible by ${formatFinishDate(pace.finishDay, locale)}.`,
  };
}

export type StreakTone = 'kept' | 'waiting' | 'fresh' | 'none';

/** The gentle line beside the streak. `waiting` is the at-risk state: yesterday counts, today is open. */
export function streakLine(streak: Pick<StreakInfo, 'current' | 'today' | 'atRisk' | 'totalDays'>): { tone: StreakTone; text: string } {
  if (streak.today) {
    return {
      tone: 'kept',
      text: streak.current > 1 ? `You have read today. ${streak.current} days and counting.` : 'You have read today. A streak starts here.',
    };
  }
  if (streak.atRisk) {
    return {
      tone: 'waiting',
      text: `Today's reading will carry your ${streak.current}-day streak forward.`,
    };
  }
  if (streak.totalDays > 0) return { tone: 'fresh', text: 'A new streak begins with today’s reading.' };
  return { tone: 'none', text: 'Your first reading in the app starts the count.' };
}

export interface MilestoneProgress {
  /** Target fraction of the Bible (0..1) */
  target: number;
  /** "10%" */
  label: string;
  /** 0..1 of the way from nothing to the target */
  progress: number;
  versesToGo: number;
}

/** The next portion-of-the-Bible milestone and how far along you are; undefined once all are reached. */
export function milestoneProgress(fraction: number, versesRead: number, versesTotal: number = TOTAL_VERSES): MilestoneProgress | undefined {
  const target = nextMilestone(fraction);
  if (target === undefined) return undefined;
  const needed = Math.ceil(target * versesTotal - 1e-6);
  const pct = target * 100;
  return {
    target,
    label: `${Number.isInteger(pct) ? pct : pct.toFixed(1)}%`,
    progress: needed > 0 ? Math.max(0, Math.min(1, versesRead / needed)) : 1,
    versesToGo: Math.max(0, needed - versesRead),
  };
}

/** Splits formatPercent's output into the number and the sign so they can be set differently. */
export function splitPercent(text: string): { value: string; sign: string } {
  return text.endsWith('%') ? { value: text.slice(0, -1), sign: '%' } : { value: text, sign: '' };
}

export type BookFilter = 'all' | 'progress' | 'unstarted' | 'complete';

export const BOOK_FILTERS: ReadonlyArray<{ id: BookFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'progress', label: 'In progress' },
  { id: 'unstarted', label: 'Not started' },
  { id: 'complete', label: 'Complete' },
];

export function isBookFilter(value: string | null | undefined): value is BookFilter {
  return value === 'all' || value === 'progress' || value === 'unstarted' || value === 'complete';
}

/** Does a book with this many chapters read belong under the filter? */
export function matchesFilter(filter: BookFilter, chaptersRead: number, chaptersTotal: number): boolean {
  switch (filter) {
    case 'progress':
      return chaptersRead > 0 && chaptersRead < chaptersTotal;
    case 'unstarted':
      return chaptersRead === 0;
    case 'complete':
      return chaptersTotal > 0 && chaptersRead >= chaptersTotal;
    default:
      return true;
  }
}

/** The chapter to offer when opening a book in the reader: the first unread one, else chapter 1. */
export function nextUnreadChapter(chapters: readonly boolean[]): number {
  const i = chapters.indexOf(false);
  return i < 0 ? 1 : i + 1;
}
