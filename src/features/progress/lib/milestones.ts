/**
 * Marks along the way — the quiet row of earned and upcoming milestones on the Journey screen.
 * A pure function of the progress summary and the streak, so it is easy to test.
 */
import type { ProgressSummary, StreakInfo } from '@/lib/stats';

export type MarkId =
  | 'first-chapter'
  | 'streak-7'
  | 'first-book'
  | 'tenth'
  | 'streak-30'
  | 'quarter'
  | 'new-testament'
  | 'half'
  | 'three-quarters'
  | 'old-testament'
  | 'whole-bible';

export type MarkKind = 'chapter' | 'streak' | 'book' | 'portion' | 'testament' | 'whole';

export interface Mark {
  id: MarkId;
  kind: MarkKind;
  /** "A week of days" */
  title: string;
  /** Two or three characters set inside the medallion: "7", "10%", "NT" */
  glyph: string;
  earned: boolean;
  /** 0..1 toward it (1 when earned) */
  progress: number;
  /** One short line: what it took (earned) or what is still needed (upcoming) */
  detail: string;
}

type Input = Pick<
  ProgressSummary,
  'chaptersRead' | 'chaptersTotal' | 'versesRead' | 'versesTotal' | 'fraction' | 'booksCompleted' | 'books' | 'testaments'
>;
type Streak = Pick<StreakInfo, 'current' | 'longest'>;

const clamp01 = (n: number) => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** Every mark in the order they are usually reached. */
export function computeMarks(summary: Input, streak: Streak, locale?: string): Mark[] {
  const num = (n: number) => n.toLocaleString(locale);
  const best = Math.max(streak.current, streak.longest);

  const streakMark = (id: MarkId, days: number, title: string): Mark => {
    const earned = best >= days;
    const left = days - streak.current;
    return {
      id,
      kind: 'streak',
      title,
      glyph: String(days),
      earned,
      progress: earned ? 1 : clamp01(streak.current / days),
      detail: earned
        ? `${days} days in a row`
        : streak.current > 0
          ? `${left} more ${plural(left, 'day', 'days')} in a row`
          : `Read ${days} days in a row`,
    };
  };

  const portionMark = (id: MarkId, target: number, title: string): Mark => {
    const needed = Math.ceil(target * summary.versesTotal - 1e-6);
    const earned = summary.versesRead >= needed;
    const left = needed - summary.versesRead;
    return {
      id,
      kind: 'portion',
      title,
      glyph: `${Math.round(target * 100)}%`,
      earned,
      progress: earned ? 1 : clamp01(summary.versesRead / needed),
      detail: earned ? `${num(needed)} verses and counting` : `${num(left)} ${plural(left, 'verse', 'verses')} to go`,
    };
  };

  const testamentMark = (id: MarkId, key: 'OT' | 'NT', title: string): Mark => {
    const t = summary.testaments[key];
    const earned = t.chaptersTotal > 0 && t.chaptersRead >= t.chaptersTotal;
    const left = t.chaptersTotal - t.chaptersRead;
    return {
      id,
      kind: 'testament',
      title,
      glyph: key,
      earned,
      progress: earned ? 1 : clamp01(t.fraction),
      detail: earned ? `All ${num(t.chaptersTotal)} chapters` : `${num(left)} ${plural(left, 'chapter', 'chapters')} to go`,
    };
  };

  // The book nearest to being finished (among those already begun).
  const firstDone = summary.books.find((b) => b.complete);
  const nearest = summary.books
    .filter((b) => !b.complete && b.chaptersRead > 0)
    .sort((a, b) => a.chaptersTotal - a.chaptersRead - (b.chaptersTotal - b.chaptersRead) || b.chapterFraction - a.chapterFraction)[0];
  const nearestLeft = nearest ? nearest.chaptersTotal - nearest.chaptersRead : 0;
  const firstBook: Mark = {
    id: 'first-book',
    kind: 'book',
    title: 'A book, cover to cover',
    glyph: '1',
    earned: summary.booksCompleted > 0,
    progress: summary.booksCompleted > 0 ? 1 : clamp01(nearest?.chapterFraction ?? 0),
    detail:
      summary.booksCompleted > 0
        ? summary.booksCompleted === 1
          ? `${firstDone?.book.name ?? 'One book'}, complete`
          : `${num(summary.booksCompleted)} books complete`
        : nearest
          ? `${num(nearestLeft)} ${plural(nearestLeft, 'chapter', 'chapters')} left in ${nearest.book.name}`
          : 'Finish any one book',
  };

  const wholeEarned = summary.chaptersRead >= summary.chaptersTotal && summary.chaptersTotal > 0;
  const wholeLeft = summary.chaptersTotal - summary.chaptersRead;

  return [
    {
      id: 'first-chapter',
      kind: 'chapter',
      title: 'The first chapter',
      glyph: '1',
      earned: summary.chaptersRead > 0,
      progress: summary.chaptersRead > 0 ? 1 : 0,
      detail: summary.chaptersRead > 0 ? 'Where it began' : 'Read one chapter',
    },
    streakMark('streak-7', 7, 'A week of days'),
    firstBook,
    portionMark('tenth', 0.1, 'A tenth of the Bible'),
    streakMark('streak-30', 30, 'Thirty days'),
    portionMark('quarter', 0.25, 'A quarter'),
    testamentMark('new-testament', 'NT', 'The New Testament'),
    portionMark('half', 0.5, 'Halfway'),
    portionMark('three-quarters', 0.75, 'Three quarters'),
    testamentMark('old-testament', 'OT', 'The Old Testament'),
    {
      id: 'whole-bible',
      kind: 'whole',
      title: 'The whole Bible',
      glyph: '66',
      earned: wholeEarned,
      progress: wholeEarned ? 1 : clamp01(summary.fraction),
      detail: wholeEarned
        ? `All ${num(summary.chaptersTotal)} chapters`
        : `${num(wholeLeft)} ${plural(wholeLeft, 'chapter', 'chapters')} to go`,
    },
  ];
}

/** How many marks are earned. */
export function earnedCount(marks: readonly Mark[]): number {
  return marks.reduce((n, m) => n + (m.earned ? 1 : 0), 0);
}

/** The first mark not yet earned (the one to show first when the row is scrolled). */
export function nextMark(marks: readonly Mark[]): Mark | undefined {
  return marks.find((m) => !m.earned);
}
