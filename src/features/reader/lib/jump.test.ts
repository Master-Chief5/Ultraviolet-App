import { describe, expect, it } from 'vitest';
import { splitQuery, suggestJumps } from './jump';

const labels = (q: string, limit?: number) => suggestJumps(q, limit).map((s) => s.label);

describe('splitQuery', () => {
  it('separates the book from the numbers', () => {
    expect(splitQuery('jn 3:16')).toEqual({ bookPart: 'jn', numberPart: '3:16' });
    expect(splitQuery('1 cor 13:4-7')).toEqual({ bookPart: '1 cor', numberPart: '13:4-7' });
    expect(splitQuery('  ps   23 ')).toEqual({ bookPart: 'ps', numberPart: '23' });
    expect(splitQuery('rom')).toEqual({ bookPart: 'rom', numberPart: '' });
    expect(splitQuery('1 j')).toEqual({ bookPart: '1 j', numberPart: '' });
    expect(splitQuery('song of solomon 2')).toEqual({ bookPart: 'song of solomon', numberPart: '2' });
  });
});

describe('suggestJumps', () => {
  it('is empty for empty input', () => {
    expect(suggestJumps('')).toEqual([]);
    expect(suggestJumps('   ')).toEqual([]);
  });

  it('opens a verse when one is typed', () => {
    const [first] = suggestJumps('jn 3:16');
    expect(first).toMatchObject({ kind: 'verse', bookId: 'JHN', chapter: 3, verse: 16, label: 'John 3:16' });
    expect(first.endVerse).toBeUndefined();
  });

  it('keeps a verse range inside one chapter', () => {
    const [first] = suggestJumps('John 3:16-18');
    expect(first).toMatchObject({ kind: 'verse', bookId: 'JHN', chapter: 3, verse: 16, endVerse: 18, label: 'John 3:16–18' });
  });

  it('drops the end verse when the range crosses chapters', () => {
    const [first] = suggestJumps('Gen 1:1-2:3');
    expect(first).toMatchObject({ kind: 'verse', bookId: 'GEN', chapter: 1, verse: 1 });
    expect(first.endVerse).toBeUndefined();
  });

  it('opens a chapter', () => {
    const [first] = suggestJumps('ps 23');
    expect(first).toMatchObject({ kind: 'chapter', bookId: 'PSA', chapter: 23, label: 'Psalm 23', hint: '6 verses' });
  });

  it('suggests books for a bare prefix, exact alias first', () => {
    const out = suggestJumps('rom');
    expect(out[0]).toMatchObject({ kind: 'book', bookId: 'ROM', label: 'Romans', hint: '16 chapters' });
  });

  it('lists every book a prefix could mean', () => {
    expect(labels('jo', 8)).toEqual(['Joshua', 'Job', 'Joel', 'Jonah', 'John']);
    expect(labels('1 j')).toEqual(['1 John']);
  });

  it('applies typed numbers to each candidate book', () => {
    const out = labels('j 3', 12);
    expect(out).toContain('Joshua 3');
    expect(out).toContain('John 3');
    expect(out).toContain('Job 3');
    // Jude has one chapter, so "3" means verse 3
    expect(out).toContain('Jude 1:3');
  });

  it('skips candidates the numbers do not fit', () => {
    // Only Psalms has a chapter 119 among the "p…" books
    expect(labels('p 119', 8)).toEqual(['Psalm 119']);
  });

  it('does not repeat the exact match', () => {
    const out = labels('john 3');
    expect(out.filter((l) => l === 'John 3')).toHaveLength(1);
  });

  it('handles long names and numbered books', () => {
    expect(labels('song of solomon 2')[0]).toBe('Song of Solomon 2');
    expect(labels('1 thess 5:16')[0]).toBe('1 Thessalonians 5:16');
    expect(suggestJumps('1 thessalonians')[0]).toMatchObject({ kind: 'book', bookId: '1TH', hint: '5 chapters' });
  });

  it('describes single-chapter books correctly', () => {
    expect(suggestJumps('jude')[0]).toMatchObject({ kind: 'book', bookId: 'JUD', hint: '1 chapter' });
  });

  it('returns nothing for text that is not a reference', () => {
    expect(suggestJumps('xyzzy')).toEqual([]);
    expect(suggestJumps('john 99')).toEqual([]);
  });

  it('respects the limit', () => {
    expect(suggestJumps('j', 3)).toHaveLength(3);
  });
});
