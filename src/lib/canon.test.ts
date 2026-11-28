import { describe, expect, it } from 'vitest';
import {
  BOOKS,
  TOTAL_CHAPTERS,
  TOTAL_VERSES,
  verseOrd,
  verseFromOrd,
  formatOrd,
  parseChapterKey,
  nextChapter,
  prevChapter,
  ALL_CHAPTER_KEYS,
} from './canon';
import { parseReference, parseOsis, findBook, suggestBooks } from './refs';

describe('canon', () => {
  it('has the whole Protestant canon', () => {
    expect(BOOKS).toHaveLength(66);
    expect(TOTAL_CHAPTERS).toBe(1189);
    expect(TOTAL_VERSES).toBe(31102);
    expect(ALL_CHAPTER_KEYS).toHaveLength(1189);
  });
  it('round-trips every verse ordinal', () => {
    for (let ord = 0; ord < TOTAL_VERSES; ord += 97) {
      const r = verseFromOrd(ord);
      expect(verseOrd(r.bookIndex, r.chapter, r.verse)).toBe(ord);
    }
    expect(verseFromOrd(0)).toMatchObject({ bookId: 'GEN', chapter: 1, verse: 1 });
    expect(verseFromOrd(TOTAL_VERSES - 1)).toMatchObject({ bookId: 'REV', chapter: 22, verse: 21 });
    expect(verseOrd(0, 1, 32)).toBe(-1);
  });
  it('walks chapters across book boundaries', () => {
    expect(nextChapter('GEN', 50)).toMatchObject({ chapter: 1, book: { id: 'EXO' } });
    expect(prevChapter('MAT', 1)).toMatchObject({ chapter: 4, book: { id: 'MAL' } });
    expect(nextChapter('REV', 22)).toBeUndefined();
    expect(parseChapterKey('1CO.13')).toMatchObject({ chapter: 13, book: { id: '1CO' } });
    expect(parseChapterKey('1CO.99')).toBeUndefined();
  });
});

describe('references', () => {
  it('parses human references', () => {
    expect(parseReference('John 3:16')?.label).toBe('John 3:16');
    expect(parseReference('jn 3:16-18')?.label).toBe('John 3:16–18');
    expect(parseReference('1 cor 13')?.label).toBe('1 Corinthians 13');
    expect(parseReference('1cor13:4')?.label).toBe('1 Corinthians 13:4');
    expect(parseReference('Ps 23')?.label).toBe('Psalm 23');
    expect(parseReference('psalm 119:105')?.label).toBe('Psalm 119:105');
    expect(parseReference('Gen 1:1-2:3')?.label).toBe('Genesis 1:1–2:3');
    expect(parseReference('Jude 3')?.label).toBe('Jude 1:3');
    expect(parseReference('Romans')?.label).toBe('Romans');
    expect(parseReference('song of songs 2:1')?.book.id).toBe('SNG');
    expect(parseReference('II Timothy 1:7')?.book.id).toBe('2TI');
    expect(parseReference('Rev. 21:4')?.label).toBe('Revelation 21:4');
  });
  it('rejects non-references', () => {
    expect(parseReference('love')).toBeUndefined();
    expect(parseReference('how to pray')).toBeUndefined();
    expect(parseReference('John 99:1')).toBeUndefined();
    expect(parseReference('faith 3')).toBeUndefined();
  });
  it('parses OSIS ranges', () => {
    const r = parseOsis('Rom.13.8-Rom.13.10')!;
    expect(formatOrd(r.startOrd, r.endOrd)).toBe('Romans 13:8–10');
    expect(parseOsis('Exod.20.1-Exod.20.26')?.endOrd).toBeGreaterThan(parseOsis('Exod.20.1')!.startOrd);
    expect(parseOsis('Ps.23')?.label).toBe('Psalm 23');
  });
  it('finds and suggests books', () => {
    expect(findBook('1 Thess')?.id).toBe('1TH');
    expect(findBook('Phil')?.id).toBe('PHP');
    expect(suggestBooks('jo').map((b) => b.id)).toEqual(expect.arrayContaining(['JOS', 'JOB', 'JOL', 'JON', 'JHN']));
  });
});
