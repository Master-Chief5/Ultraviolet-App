/** Treasured-verse colours and how saved passages map onto the verses of a chapter. */
import { chapterFirstVerseOrd, verseFromOrd, type Book } from '@/lib/canon';
import type { SavedColor } from '@/store';

export interface ColorInfo {
  id: SavedColor;
  name: string;
  /** CSS custom property holding the colour */
  cssVar: string;
}

export const SAVED_COLORS: ColorInfo[] = [
  { id: 'gold', name: 'Gold', cssVar: '--gold-300' },
  { id: 'rose', name: 'Rose', cssVar: '--rose-400' },
  { id: 'sage', name: 'Sage', cssVar: '--sage-400' },
  { id: 'sky', name: 'Sky', cssVar: '--sky-400' },
];

export function isSavedColor(value: unknown): value is SavedColor {
  return SAVED_COLORS.some((c) => c.id === value);
}

export function colorInfo(id: SavedColor): ColorInfo {
  return SAVED_COLORS.find((c) => c.id === id) ?? SAVED_COLORS[0];
}

export interface SavedLike {
  startOrd: number;
  endOrd: number;
  color: SavedColor;
  createdAt: string;
}

/**
 * The colour each verse of a chapter is marked with: verse number → colour.
 * When saved passages overlap, the most recently saved one wins.
 */
export function chapterMarks(saved: readonly SavedLike[], book: Pick<Book, 'index' | 'verses'>, chapter: number): Map<number, SavedColor> {
  const marks = new Map<number, SavedColor>();
  const count = book.verses[chapter - 1];
  if (!count || !saved.length) return marks;
  const first = chapterFirstVerseOrd(book.index, chapter);
  const last = first + count - 1;
  const hits = saved
    .filter((s) => s.endOrd >= first && s.startOrd <= last)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt)); // oldest first, so newer overwrite
  for (const s of hits) {
    const from = Math.max(first, s.startOrd);
    const to = Math.min(last, Math.max(s.startOrd, s.endOrd));
    for (let ord = from; ord <= to; ord++) marks.set(ord - first + 1, s.color);
  }
  return marks;
}

export interface OrdRange {
  startOrd: number;
  endOrd: number;
}

/**
 * Cross references for a selection: the references of every selected verse, in order,
 * without duplicates and without passages that merely point back into the selection itself.
 */
export function mergeRefs(lists: ReadonlyArray<readonly OrdRange[]>, selection: OrdRange, limit = 40): OrdRange[] {
  const seen = new Set<string>();
  const out: OrdRange[] = [];
  const longest = lists.reduce((n, l) => Math.max(n, l.length), 0);
  // interleave so the best-voted reference of each verse comes first
  for (let i = 0; i < longest && out.length < limit; i++) {
    for (const list of lists) {
      const ref = list[i];
      if (!ref) continue;
      if (ref.startOrd >= selection.startOrd && ref.endOrd <= selection.endOrd) continue;
      const key = `${ref.startOrd}-${ref.endOrd}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ startOrd: ref.startOrd, endOrd: ref.endOrd });
      if (out.length >= limit) break;
    }
  }
  return out;
}

/** Where a reference opens in the reader: its first verse, plus the end verse when it stays in that chapter. */
export function refTarget(ref: OrdRange): { bookId: string; chapter: number; verse: number; endVerse?: number } {
  const a = verseFromOrd(ref.startOrd);
  const b = ref.endOrd > ref.startOrd ? verseFromOrd(ref.endOrd) : a;
  const sameChapter = a.bookIndex === b.bookIndex && a.chapter === b.chapter;
  return {
    bookId: a.bookId,
    chapter: a.chapter,
    verse: a.verse,
    endVerse: sameChapter && b.verse > a.verse ? b.verse : undefined,
  };
}
