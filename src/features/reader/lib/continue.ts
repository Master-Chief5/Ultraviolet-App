/** "Continue reading": the chapter after the most recently read one. */
import { nextChapter, parseChapterKey, type ChapterKey, type ChapterRef } from '@/lib/canon';

export interface LogLike {
  key: ChapterKey;
  /** ISO timestamp */
  at: string;
  day: string;
}

export interface ContinuePoint {
  /** The chapter that was read last */
  last: ChapterRef;
  /** The chapter to open next */
  next: ChapterRef;
  /** When `last` was read (ISO) and the local day it belongs to */
  at: string;
  day: string;
}

/**
 * Find where to pick up. Uses the newest log event with a valid chapter; returns undefined
 * when nothing has been read yet or the last chapter read was Revelation 22.
 */
export function continuePoint(log: readonly LogLike[]): ContinuePoint | undefined {
  let latest: LogLike | undefined;
  for (const e of log) {
    if (!parseChapterKey(e.key)) continue;
    if (!latest || e.at >= latest.at) latest = e;
  }
  if (!latest) return undefined;
  const last = parseChapterKey(latest.key);
  if (!last) return undefined;
  const next = nextChapter(last.book.id, last.chapter);
  if (!next) return undefined;
  return { last, next, at: latest.at, day: latest.day };
}

/** The first chapter of a book that has not been read; undefined when the book is complete. */
export function firstUnread(chapters: readonly boolean[]): number | undefined {
  const i = chapters.indexOf(false);
  return i < 0 ? undefined : i + 1;
}
