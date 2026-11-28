/**
 * Pure helpers for the reader: verse selection maths, copy formatting, poetry detection,
 * paragraphing, scroll-direction logic, keyboard guards and "continue reading".
 * No React, no DOM globals — everything here is unit-tested.
 */
import { getBook, nextChapter, parseChapterKey, type Book, type BookId, type ChapterRef } from '@/lib/canon';

// ───────────────────────────── selection ─────────────────────────────

/** An inclusive verse-number range inside one chapter. */
export interface VerseRange {
  start: number;
  end: number;
}

/**
 * Tap logic: nothing selected → select the verse; tap inside the selection → clear;
 * tap outside → extend the range to include it.
 */
export function nextSelection(sel: VerseRange | null, verse: number): VerseRange | null {
  if (!sel) return { start: verse, end: verse };
  if (verse >= sel.start && verse <= sel.end) return null;
  return { start: Math.min(sel.start, verse), end: Math.max(sel.end, verse) };
}

export function inRange(range: VerseRange | null | undefined, verse: number): boolean {
  return !!range && verse >= range.start && verse <= range.end;
}

/** Clamp ?v / ?ev URL params to a valid range in a chapter of `count` verses. */
export function rangeFromParams(verse: number | undefined, endVerse: number | undefined, count: number): VerseRange | null {
  if (!verse || verse < 1 || verse > count) return null;
  const end = endVerse && endVerse > verse ? Math.min(endVerse, count) : verse;
  return { start: verse, end };
}

// ───────────────────────────── copy / share ─────────────────────────────

/** "“text”\n— John 3:16 (BSB)" */
export function formatQuote(text: string, reference: string, abbr: string): string {
  const body = text.trim().replace(/\s+/g, ' ');
  return `“${body}”\n— ${reference} (${abbr})`;
}

// ───────────────────────────── layout ─────────────────────────────

/** Poetry is set one verse per line: Job–Song of Songs and Lamentations. */
export function isPoetry(book: Book | BookId | undefined): boolean {
  const b = typeof book === 'string' ? getBook(book) : book;
  if (!b) return false;
  return b.group === 'wisdom' || b.id === 'LAM';
}

/**
 * Split prose verses into readable paragraphs. The source texts carry no paragraph marks, so we
 * break gently: only after a verse that ends a sentence, once a paragraph holds enough words.
 * Returns arrays of indices into `texts`.
 */
export function paragraphs(texts: readonly string[], targetWords = 110): number[][] {
  const out: number[][] = [];
  let cur: number[] = [];
  let words = 0;
  texts.forEach((t, i) => {
    cur.push(i);
    words += t.split(/\s+/).filter(Boolean).length;
    const endsSentence = /[.!?][”’"')\]]*\s*$/.test(t);
    if (words >= targetWords && endsSentence && i < texts.length - 1) {
      out.push(cur);
      cur = [];
      words = 0;
    }
  });
  if (cur.length) out.push(cur);
  return out;
}

// ───────────────────────────── scroll direction ─────────────────────────────

/**
 * Should the reader's top bar be hidden after scrolling from `prevY` to `y`?
 * Always shown near the top; hidden when moving down by more than `threshold`, shown when moving up.
 * Small jitters keep the current state.
 */
export function barHidden(prevY: number, y: number, hidden: boolean, threshold = 6, topZone = 72): boolean {
  if (y <= topZone) return false;
  const dy = y - prevY;
  if (dy > threshold) return true;
  if (dy < -threshold) return false;
  return hidden;
}

// ───────────────────────────── keyboard ─────────────────────────────

export interface KeyContext {
  key: string;
  /** Lower-case tag name of the event target */
  tag?: string;
  editable?: boolean;
  modifier?: boolean;
  /** A dialog / sheet is open */
  dialogOpen?: boolean;
}

/** Map ←/→ to a chapter step, or 0 when the key should be left alone. */
export function chapterStepForKey(c: KeyContext): -1 | 0 | 1 {
  if (c.modifier || c.dialogOpen || c.editable) return 0;
  if (c.tag && ['input', 'textarea', 'select'].includes(c.tag)) return 0;
  if (c.key === 'ArrowLeft') return -1;
  if (c.key === 'ArrowRight') return 1;
  return 0;
}

// ───────────────────────────── continue reading ─────────────────────────────

/** The chapter after the most recently read one (by log time), if any. */
export function continueFrom(log: ReadonlyArray<{ key: string; at: string }>): ChapterRef | undefined {
  let latest: { key: string; at: string } | undefined;
  for (const e of log) if (!latest || e.at > latest.at) latest = e;
  if (!latest) return undefined;
  const ref = parseChapterKey(latest.key);
  return ref ? nextChapter(ref.book.id, ref.chapter) : undefined;
}

/** Validate a route's :bookId/:chapter. */
export function resolveChapter(bookId: string | undefined, chapter: string | undefined): ChapterRef | undefined {
  if (!bookId || !chapter || !/^\d+$/.test(chapter)) return undefined;
  const book = getBook(bookId);
  const n = Number(chapter);
  if (!book || n < 1 || n > book.chapterCount) return undefined;
  return { book, chapter: n };
}

