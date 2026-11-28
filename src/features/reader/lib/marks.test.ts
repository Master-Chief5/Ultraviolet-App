import { describe, expect, it } from 'vitest';
import { getBook, verseOrd } from '@/lib/canon';
import { SAVED_COLORS, chapterMarks, colorInfo, isSavedColor, mergeRefs, refTarget } from './marks';

const john = getBook('JHN')!;
const ord = (chapter: number, verse: number) => verseOrd(john.index, chapter, verse);
const saved = (c1: number, v1: number, c2: number, v2: number, color: 'gold' | 'rose' | 'sage' | 'sky', createdAt = '2026-11-01T00:00:00.000Z') => ({
  startOrd: ord(c1, v1),
  endOrd: ord(c2, v2),
  color,
  createdAt,
});

describe('colours', () => {
  it('offers the four treasury colours', () => {
    expect(SAVED_COLORS.map((c) => c.id)).toEqual(['gold', 'rose', 'sage', 'sky']);
    expect(isSavedColor('rose')).toBe(true);
    expect(isSavedColor('purple')).toBe(false);
    expect(isSavedColor(undefined)).toBe(false);
    expect(colorInfo('sage').name).toBe('Sage');
  });
});

describe('chapterMarks', () => {
  it('is empty with nothing saved', () => {
    expect(chapterMarks([], john, 3).size).toBe(0);
  });

  it('marks a single verse and a range', () => {
    const marks = chapterMarks([saved(3, 16, 3, 16, 'gold'), saved(3, 19, 3, 21, 'sky')], john, 3);
    expect([...marks.entries()]).toEqual([
      [16, 'gold'],
      [19, 'sky'],
      [20, 'sky'],
      [21, 'sky'],
    ]);
  });

  it('ignores passages in other chapters', () => {
    expect(chapterMarks([saved(4, 1, 4, 3, 'rose')], john, 3).size).toBe(0);
  });

  it('clips a passage that runs across chapters', () => {
    const marks = chapterMarks([saved(2, 24, 3, 2, 'sage')], john, 3);
    expect([...marks.keys()]).toEqual([1, 2]);
    const prev = chapterMarks([saved(2, 24, 3, 2, 'sage')], john, 2);
    expect([...prev.keys()]).toEqual([24, 25]);
  });

  it('lets the newest save win where passages overlap', () => {
    const marks = chapterMarks(
      [saved(3, 16, 3, 18, 'gold', '2026-11-05T00:00:00.000Z'), saved(3, 17, 3, 17, 'rose', '2026-11-09T00:00:00.000Z')],
      john,
      3,
    );
    expect(marks.get(16)).toBe('gold');
    expect(marks.get(17)).toBe('rose');
    expect(marks.get(18)).toBe('gold');
  });

  it('returns nothing for a chapter that does not exist', () => {
    expect(chapterMarks([saved(3, 16, 3, 16, 'gold')], john, 99).size).toBe(0);
  });
});

describe('mergeRefs', () => {
  const sel = { startOrd: 100, endOrd: 101 };
  it('interleaves, removes duplicates and keeps order', () => {
    const merged = mergeRefs(
      [
        [{ startOrd: 5, endOrd: 5 }, { startOrd: 9, endOrd: 10 }],
        [{ startOrd: 7, endOrd: 7 }, { startOrd: 5, endOrd: 5 }, { startOrd: 30, endOrd: 30 }],
      ],
      sel,
    );
    expect(merged).toEqual([
      { startOrd: 5, endOrd: 5 },
      { startOrd: 7, endOrd: 7 },
      { startOrd: 9, endOrd: 10 },
      { startOrd: 30, endOrd: 30 },
    ]);
  });
  it('drops references that point back inside the selection', () => {
    expect(mergeRefs([[{ startOrd: 101, endOrd: 101 }, { startOrd: 99, endOrd: 101 }]], sel)).toEqual([{ startOrd: 99, endOrd: 101 }]);
  });
  it('respects the limit', () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ startOrd: 1000 + i, endOrd: 1000 + i }));
    expect(mergeRefs([many], sel, 12)).toHaveLength(12);
  });
  it('handles no lists', () => {
    expect(mergeRefs([], sel)).toEqual([]);
  });
});

describe('refTarget', () => {
  it('opens at the first verse', () => {
    expect(refTarget({ startOrd: ord(3, 16), endOrd: ord(3, 16) })).toEqual({ bookId: 'JHN', chapter: 3, verse: 16, endVerse: undefined });
  });
  it('keeps the end verse inside one chapter only', () => {
    expect(refTarget({ startOrd: ord(3, 16), endOrd: ord(3, 18) })).toEqual({ bookId: 'JHN', chapter: 3, verse: 16, endVerse: 18 });
    expect(refTarget({ startOrd: ord(2, 24), endOrd: ord(3, 2) })).toEqual({ bookId: 'JHN', chapter: 2, verse: 24, endVerse: undefined });
  });
});
