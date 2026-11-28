import { describe, expect, it } from 'vitest';
import { ALL_CHAPTER_KEYS, BOOKS, TOTAL_VERSES, chapterKey } from '@/lib/canon';
import { summarize } from '@/lib/stats';
import { computeMarks, earnedCount, nextMark, type Mark, type MarkId } from './milestones';

const readOf = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, true]));
const bookKeys = (id: string) => {
  const b = BOOKS.find((x) => x.id === id)!;
  return b.verses.map((_, i) => chapterKey(id, i + 1));
};
const byId = (marks: Mark[]) => Object.fromEntries(marks.map((m) => [m.id, m])) as Record<MarkId, Mark>;
const NO_STREAK = { current: 0, longest: 0 };

describe('computeMarks', () => {
  it('starts with everything ahead and nothing earned', () => {
    const marks = computeMarks(summarize({}), NO_STREAK, 'en-GB');
    expect(marks).toHaveLength(11);
    expect(new Set(marks.map((m) => m.id)).size).toBe(11);
    expect(earnedCount(marks)).toBe(0);
    expect(marks.every((m) => m.progress === 0 && m.detail.length > 0 && m.title.length > 0)).toBe(true);
    const m = byId(marks);
    expect(m['first-chapter'].detail).toBe('Read one chapter');
    expect(m['streak-7'].detail).toBe('Read 7 days in a row');
    expect(m['first-book'].detail).toBe('Finish any one book');
    expect(m['tenth'].detail).toBe('3,111 verses to go');
    expect(m['new-testament'].detail).toBe('260 chapters to go');
    expect(m['old-testament'].detail).toBe('929 chapters to go');
    expect(m['whole-bible'].detail).toBe('1,189 chapters to go');
    expect(nextMark(marks)?.id).toBe('first-chapter');
  });

  it('earns the first chapter and tracks the nearest book', () => {
    const marks = byId(computeMarks(summarize(readOf(['RUT.1', 'RUT.2', 'RUT.3', 'GEN.1'])), { current: 3, longest: 3 }, 'en-GB'));
    expect(marks['first-chapter']).toMatchObject({ earned: true, progress: 1, detail: 'Where it began' });
    expect(marks['first-book']).toMatchObject({ earned: false, detail: '1 chapter left in Ruth' });
    expect(marks['first-book'].progress).toBeCloseTo(0.75);
    expect(marks['streak-7']).toMatchObject({ earned: false, detail: '4 more days in a row' });
    expect(marks['streak-7'].progress).toBeCloseTo(3 / 7);
    expect(marks['streak-30'].detail).toBe('27 more days in a row');
  });

  it('counts a past streak even when the current one is shorter', () => {
    const marks = byId(computeMarks(summarize(readOf(['GEN.1'])), { current: 1, longest: 9 }, 'en-GB'));
    expect(marks['streak-7']).toMatchObject({ earned: true, progress: 1, detail: '7 days in a row' });
    expect(marks['streak-30']).toMatchObject({ earned: false, detail: '29 more days in a row' });
    const one = byId(computeMarks(summarize(readOf(['GEN.1'])), { current: 6, longest: 6 }, 'en-GB'));
    expect(one['streak-7'].detail).toBe('1 more day in a row');
  });

  it('names a finished book', () => {
    const one = byId(computeMarks(summarize(readOf(bookKeys('RUT'))), NO_STREAK, 'en-GB'));
    expect(one['first-book']).toMatchObject({ earned: true, progress: 1, detail: 'Ruth, complete' });
    const two = byId(computeMarks(summarize(readOf([...bookKeys('RUT'), ...bookKeys('JUD')])), NO_STREAK, 'en-GB'));
    expect(two['first-book'].detail).toBe('2 books complete');
  });

  it('measures portions by verses, the honest way', () => {
    // Psalm 119 is one chapter but 176 verses
    const s = summarize(readOf(['PSA.119']));
    const marks = byId(computeMarks(s, NO_STREAK, 'en-GB'));
    expect(marks['tenth'].detail).toBe(`${(3111 - 176).toLocaleString('en-GB')} verses to go`);
    expect(marks['tenth'].progress).toBeCloseTo(176 / 3111);

    // read from Genesis until just past a tenth of the verses
    const keys: string[] = [];
    let verses = 0;
    for (const b of BOOKS) {
      for (let c = 1; c <= b.chapterCount && verses < TOTAL_VERSES * 0.1; c++) {
        keys.push(chapterKey(b.id, c));
        verses += b.verses[c - 1];
      }
    }
    const tenth = byId(computeMarks(summarize(readOf(keys)), NO_STREAK, 'en-GB'));
    expect(tenth['tenth']).toMatchObject({ earned: true, progress: 1 });
    expect(tenth['quarter'].earned).toBe(false);
    expect(tenth['quarter'].progress).toBeGreaterThan(0.39);
    expect(tenth['quarter'].progress).toBeLessThan(0.45);

    const before = byId(computeMarks(summarize(readOf(keys.slice(0, -1))), NO_STREAK, 'en-GB'));
    expect(before['tenth'].earned).toBe(false);
    expect(before['tenth'].detail).toMatch(/^\d+ verses? to go$/);
  });

  it('earns each testament on its own', () => {
    const nt = BOOKS.filter((b) => b.testament === 'NT').flatMap((b) => bookKeys(b.id));
    const marks = byId(computeMarks(summarize(readOf(nt)), NO_STREAK, 'en-GB'));
    expect(marks['new-testament']).toMatchObject({ earned: true, detail: 'All 260 chapters' });
    expect(marks['old-testament']).toMatchObject({ earned: false, progress: 0 });
    expect(marks['whole-bible'].earned).toBe(false);
    expect(marks['whole-bible'].detail).toBe('929 chapters to go');
    expect(marks['tenth'].earned).toBe(true);
    expect(marks['quarter'].earned).toBe(true);
    expect(marks['half'].earned).toBe(false);
  });

  it('earns everything when everything is read', () => {
    const marks = computeMarks(summarize(readOf(ALL_CHAPTER_KEYS)), { current: 40, longest: 40 }, 'en-GB');
    expect(earnedCount(marks)).toBe(marks.length);
    expect(marks.every((m) => m.progress === 1)).toBe(true);
    expect(nextMark(marks)).toBeUndefined();
    expect(byId(marks)['whole-bible'].detail).toBe('All 1,189 chapters');
  });

  it('keeps progress inside 0..1 and earned marks at 1', () => {
    for (const n of [1, 40, 300, 700, 1188]) {
      const marks = computeMarks(summarize(readOf(ALL_CHAPTER_KEYS.slice(0, n))), { current: n % 9, longest: n % 33 });
      for (const m of marks) {
        expect(m.progress).toBeGreaterThanOrEqual(0);
        expect(m.progress).toBeLessThanOrEqual(1);
        if (m.earned) expect(m.progress).toBe(1);
        else expect(m.progress).toBeLessThan(1);
      }
    }
  });
});
