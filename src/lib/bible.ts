/**
 * Bible text access. Each translation is one JSON file in /data/bible/<id>.json:
 *
 *   { id, abbr, name, books: string[][][] }      // books[bookIndex][chapter-1][verse-1] = text
 *
 * Every translation shares the BSB versification (same shape as src/data/verse-counts.json);
 * verses a translation does not contain are empty strings.
 *
 * Works in the main thread and in workers (only uses fetch).
 */
import { BOOKS, verseFromOrd, type BookId, getBook, WORDS_PER_MINUTE } from './canon';

export type TranslationId = 'bsb' | 'kjv' | 'web';

export interface TranslationInfo {
  id: TranslationId;
  abbr: string;
  name: string;
  /** One-line description for pickers */
  blurb: string;
  year: string;
}

export const TRANSLATIONS: TranslationInfo[] = [
  {
    id: 'bsb',
    abbr: 'BSB',
    name: 'Berean Standard Bible',
    blurb: 'Modern, clear and faithful. Public domain.',
    year: '2023',
  },
  {
    id: 'kjv',
    abbr: 'KJV',
    name: 'King James Version',
    blurb: 'The majestic classic of 1611 (1769 text).',
    year: '1769',
  },
  {
    id: 'web',
    abbr: 'WEB',
    name: 'World English Bible',
    blurb: 'A modern update of the American Standard Version.',
    year: '2000',
  },
];

export function translationInfo(id: TranslationId): TranslationInfo {
  return TRANSLATIONS.find((t) => t.id === id) ?? TRANSLATIONS[0];
}

export interface TranslationData {
  id: TranslationId;
  abbr: string;
  name: string;
  /** books[bookIndex][chapter-1][verse-1] */
  books: string[][][];
}

const cache = new Map<TranslationId, Promise<TranslationData>>();
const loaded = new Map<TranslationId, TranslationData>();

function dataUrl(id: TranslationId): string {
  const base = (import.meta.env?.BASE_URL as string | undefined) ?? '/';
  return `${base}data/bible/${id}.json`;
}

/** Load (and memoise) a whole translation. ~4 MB JSON, served from the service-worker cache offline. */
export function loadTranslation(id: TranslationId): Promise<TranslationData> {
  let p = cache.get(id);
  if (!p) {
    p = fetch(dataUrl(id))
      .then((r) => {
        if (!r.ok) throw new Error(`Could not load ${id.toUpperCase()} (${r.status})`);
        return r.json() as Promise<TranslationData>;
      })
      .then((data) => {
        loaded.set(id, data);
        return data;
      })
      .catch((err) => {
        cache.delete(id);
        throw err;
      });
    cache.set(id, p);
  }
  return p;
}

/** Synchronous access to an already-loaded translation (undefined until loadTranslation resolves). */
export function getLoadedTranslation(id: TranslationId): TranslationData | undefined {
  return loaded.get(id);
}

export interface Verse {
  /** 1-based verse number */
  n: number;
  text: string;
}

/** Verses of a chapter (empty/omitted verses are filtered out). */
export function chapterVerses(data: TranslationData, bookId: BookId, chapter: number): Verse[] {
  const book = getBook(bookId);
  if (!book) return [];
  const raw = data.books[book.index]?.[chapter - 1] ?? [];
  const out: Verse[] = [];
  raw.forEach((text, i) => {
    if (text) out.push({ n: i + 1, text });
  });
  return out;
}

/** Text of one verse, '' when missing. */
export function verseText(data: TranslationData, bookIndex: number, chapter: number, verse: number): string {
  return data.books[bookIndex]?.[chapter - 1]?.[verse - 1] ?? '';
}

/** Text of a verse by global ordinal. */
export function verseTextByOrd(data: TranslationData, ord: number): string {
  const r = verseFromOrd(ord);
  return verseText(data, r.bookIndex, r.chapter, r.verse);
}

/** Text of an inclusive ordinal range joined with spaces. */
export function passageText(data: TranslationData, startOrd: number, endOrd: number): string {
  const parts: string[] = [];
  for (let o = startOrd; o <= endOrd; o++) {
    const t = verseTextByOrd(data, o);
    if (t) parts.push(t);
  }
  return parts.join(' ');
}

/** Rough word count of a chapter, for reading-time estimates. */
export function chapterWordCount(data: TranslationData, bookId: BookId, chapter: number): number {
  let n = 0;
  for (const v of chapterVerses(data, bookId, chapter)) n += v.text.split(/\s+/).length;
  return n;
}

/** Minutes to read a chapter at a reflective pace (~180 wpm), minimum 1. */
export function readingMinutes(words: number): number {
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

/** Sanity check used by tests and the data scripts. */
export function hasCanonShape(data: TranslationData): boolean {
  return (
    data.books.length === BOOKS.length &&
    BOOKS.every(
      (b, i) =>
        data.books[i].length === b.chapterCount &&
        b.verses.every((count, c) => data.books[i][c].length === count),
    )
  );
}
