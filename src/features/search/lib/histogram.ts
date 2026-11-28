import { BOOKS, GROUPS, type BookGroup } from '@/lib/canon';

export interface GroupBucket {
  id: BookGroup;
  name: string;
  count: number;
  /** book indexes in the group */
  books: number[];
}

/** Sum a 66-length per-book histogram into the canon's sections (in canonical order). */
export function groupHistogram(hist: readonly number[]): GroupBucket[] {
  return GROUPS.map((g) => {
    const books = BOOKS.filter((b) => b.group === g.id).map((b) => b.index);
    const count = books.reduce((a, i) => a + (Number(hist[i]) || 0), 0);
    return { id: g.id, name: g.name, count, books };
  });
}

/**
 * Bar heights 0..1 for counts. Square-root scale so one dominant book does not flatten the rest;
 * any non-zero count gets at least `floor` so it stays visible.
 */
export function barHeights(counts: readonly number[], floor = 0.08): number[] {
  const max = Math.max(0, ...counts.map((c) => Number(c) || 0));
  if (max <= 0) return counts.map(() => 0);
  return counts.map((c) => {
    const v = Number(c) || 0;
    if (v <= 0) return 0;
    return Math.max(floor, Math.sqrt(v / max));
  });
}

/** Number of books with at least one hit. */
export function booksWithHits(hist: readonly number[]): number {
  return hist.reduce((a, c) => a + (c > 0 ? 1 : 0), 0);
}
