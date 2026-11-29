/**
 * The canon: 66 books, their chapters and verse counts (Berean Standard Bible versification),
 * plus the ordinal maths that every feature shares.
 *
 * Coordinates used across the app:
 *  - bookIndex: 0..65 (canonical order)
 *  - BookId:    USFM three-letter code ("GEN", "PSA", "1CO", "REV")
 *  - chapter / verse: 1-based
 *  - ChapterKey: `${BookId}.${chapter}` e.g. "JHN.3"   (unit of reading progress)
 *  - chapterOrd: 0..1188  global chapter ordinal
 *  - verseOrd:   0..31101 global verse ordinal (used by search, topics, cross references, embeddings)
 */
import verseCounts from '../data/verse-counts.json';
import chapterWordCounts from '../data/chapter-words.json';

export type Testament = 'OT' | 'NT';

export type BookGroup =
  | 'law'
  | 'history'
  | 'wisdom'
  | 'major-prophets'
  | 'minor-prophets'
  | 'gospels'
  | 'acts'
  | 'paul'
  | 'general-letters'
  | 'revelation';

export type BookId = string;
export type ChapterKey = string;

export interface Book {
  /** 0..65 */
  index: number;
  /** USFM code, e.g. "GEN" */
  id: BookId;
  /** OSIS code, e.g. "Gen", "1Cor" */
  osis: string;
  /** Full display name, e.g. "Song of Solomon" */
  name: string;
  /** Short display name, e.g. "Song" */
  abbr: string;
  testament: Testament;
  group: BookGroup;
  /** Verse count per chapter (index 0 = chapter 1) */
  verses: number[];
  /** Number of chapters */
  chapterCount: number;
  /** Total verses in the book */
  verseCount: number;
  /** Global ordinal of chapter 1 of this book */
  firstChapterOrd: number;
  /** Global ordinal of verse 1:1 of this book */
  firstVerseOrd: number;
}

export interface GroupInfo {
  id: BookGroup;
  name: string;
  testament: Testament;
  /** One-line description for UI */
  blurb: string;
}

export const GROUPS: GroupInfo[] = [
  { id: 'law', name: 'The Law', testament: 'OT', blurb: 'Beginnings, covenant and the giving of the Law' },
  { id: 'history', name: 'History', testament: 'OT', blurb: 'Israel in the land, the kingdom, exile and return' },
  { id: 'wisdom', name: 'Wisdom & Poetry', testament: 'OT', blurb: 'Songs, prayers and the art of living well' },
  { id: 'major-prophets', name: 'Major Prophets', testament: 'OT', blurb: 'Warning, lament and blazing hope' },
  { id: 'minor-prophets', name: 'Minor Prophets', testament: 'OT', blurb: 'Twelve short, piercing voices' },
  { id: 'gospels', name: 'Gospels', testament: 'NT', blurb: 'The life, death and resurrection of Jesus' },
  { id: 'acts', name: 'Acts', testament: 'NT', blurb: 'The Spirit and the birth of the Church' },
  { id: 'paul', name: 'Letters of Paul', testament: 'NT', blurb: 'Grace explained and lived out' },
  { id: 'general-letters', name: 'General Letters', testament: 'NT', blurb: 'Faith that endures and works' },
  { id: 'revelation', name: 'Revelation', testament: 'NT', blurb: 'The unveiling of the end and the new beginning' },
];

type Row = [id: string, osis: string, name: string, abbr: string, group: BookGroup];

const ROWS: Row[] = [
  ['GEN', 'Gen', 'Genesis', 'Gen', 'law'],
  ['EXO', 'Exod', 'Exodus', 'Exod', 'law'],
  ['LEV', 'Lev', 'Leviticus', 'Lev', 'law'],
  ['NUM', 'Num', 'Numbers', 'Num', 'law'],
  ['DEU', 'Deut', 'Deuteronomy', 'Deut', 'law'],
  ['JOS', 'Josh', 'Joshua', 'Josh', 'history'],
  ['JDG', 'Judg', 'Judges', 'Judg', 'history'],
  ['RUT', 'Ruth', 'Ruth', 'Ruth', 'history'],
  ['1SA', '1Sam', '1 Samuel', '1 Sam', 'history'],
  ['2SA', '2Sam', '2 Samuel', '2 Sam', 'history'],
  ['1KI', '1Kgs', '1 Kings', '1 Kgs', 'history'],
  ['2KI', '2Kgs', '2 Kings', '2 Kgs', 'history'],
  ['1CH', '1Chr', '1 Chronicles', '1 Chr', 'history'],
  ['2CH', '2Chr', '2 Chronicles', '2 Chr', 'history'],
  ['EZR', 'Ezra', 'Ezra', 'Ezra', 'history'],
  ['NEH', 'Neh', 'Nehemiah', 'Neh', 'history'],
  ['EST', 'Esth', 'Esther', 'Esth', 'history'],
  ['JOB', 'Job', 'Job', 'Job', 'wisdom'],
  ['PSA', 'Ps', 'Psalms', 'Ps', 'wisdom'],
  ['PRO', 'Prov', 'Proverbs', 'Prov', 'wisdom'],
  ['ECC', 'Eccl', 'Ecclesiastes', 'Eccl', 'wisdom'],
  ['SNG', 'Song', 'Song of Solomon', 'Song', 'wisdom'],
  ['ISA', 'Isa', 'Isaiah', 'Isa', 'major-prophets'],
  ['JER', 'Jer', 'Jeremiah', 'Jer', 'major-prophets'],
  ['LAM', 'Lam', 'Lamentations', 'Lam', 'major-prophets'],
  ['EZK', 'Ezek', 'Ezekiel', 'Ezek', 'major-prophets'],
  ['DAN', 'Dan', 'Daniel', 'Dan', 'major-prophets'],
  ['HOS', 'Hos', 'Hosea', 'Hos', 'minor-prophets'],
  ['JOL', 'Joel', 'Joel', 'Joel', 'minor-prophets'],
  ['AMO', 'Amos', 'Amos', 'Amos', 'minor-prophets'],
  ['OBA', 'Obad', 'Obadiah', 'Obad', 'minor-prophets'],
  ['JON', 'Jonah', 'Jonah', 'Jonah', 'minor-prophets'],
  ['MIC', 'Mic', 'Micah', 'Mic', 'minor-prophets'],
  ['NAM', 'Nah', 'Nahum', 'Nah', 'minor-prophets'],
  ['HAB', 'Hab', 'Habakkuk', 'Hab', 'minor-prophets'],
  ['ZEP', 'Zeph', 'Zephaniah', 'Zeph', 'minor-prophets'],
  ['HAG', 'Hag', 'Haggai', 'Hag', 'minor-prophets'],
  ['ZEC', 'Zech', 'Zechariah', 'Zech', 'minor-prophets'],
  ['MAL', 'Mal', 'Malachi', 'Mal', 'minor-prophets'],
  ['MAT', 'Matt', 'Matthew', 'Matt', 'gospels'],
  ['MRK', 'Mark', 'Mark', 'Mark', 'gospels'],
  ['LUK', 'Luke', 'Luke', 'Luke', 'gospels'],
  ['JHN', 'John', 'John', 'John', 'gospels'],
  ['ACT', 'Acts', 'Acts', 'Acts', 'acts'],
  ['ROM', 'Rom', 'Romans', 'Rom', 'paul'],
  ['1CO', '1Cor', '1 Corinthians', '1 Cor', 'paul'],
  ['2CO', '2Cor', '2 Corinthians', '2 Cor', 'paul'],
  ['GAL', 'Gal', 'Galatians', 'Gal', 'paul'],
  ['EPH', 'Eph', 'Ephesians', 'Eph', 'paul'],
  ['PHP', 'Phil', 'Philippians', 'Phil', 'paul'],
  ['COL', 'Col', 'Colossians', 'Col', 'paul'],
  ['1TH', '1Thess', '1 Thessalonians', '1 Thess', 'paul'],
  ['2TH', '2Thess', '2 Thessalonians', '2 Thess', 'paul'],
  ['1TI', '1Tim', '1 Timothy', '1 Tim', 'paul'],
  ['2TI', '2Tim', '2 Timothy', '2 Tim', 'paul'],
  ['TIT', 'Titus', 'Titus', 'Titus', 'paul'],
  ['PHM', 'Phlm', 'Philemon', 'Phlm', 'paul'],
  ['HEB', 'Heb', 'Hebrews', 'Heb', 'general-letters'],
  ['JAS', 'Jas', 'James', 'Jas', 'general-letters'],
  ['1PE', '1Pet', '1 Peter', '1 Pet', 'general-letters'],
  ['2PE', '2Pet', '2 Peter', '2 Pet', 'general-letters'],
  ['1JN', '1John', '1 John', '1 John', 'general-letters'],
  ['2JN', '2John', '2 John', '2 John', 'general-letters'],
  ['3JN', '3John', '3 John', '3 John', 'general-letters'],
  ['JUD', 'Jude', 'Jude', 'Jude', 'general-letters'],
  ['REV', 'Rev', 'Revelation', 'Rev', 'revelation'],
];

const COUNTS = verseCounts as number[][];

function build(): Book[] {
  const out: Book[] = [];
  let chapterOrd = 0;
  let verseOrd = 0;
  ROWS.forEach(([id, osis, name, abbr, group], index) => {
    const verses = COUNTS[index];
    const verseCount = verses.reduce((a, b) => a + b, 0);
    out.push({
      index,
      id,
      osis,
      name,
      abbr,
      testament: index < 39 ? 'OT' : 'NT',
      group,
      verses,
      chapterCount: verses.length,
      verseCount,
      firstChapterOrd: chapterOrd,
      firstVerseOrd: verseOrd,
    });
    chapterOrd += verses.length;
    verseOrd += verseCount;
  });
  return out;
}

/** All 66 books in canonical order. */
export const BOOKS: Book[] = build();

export const TOTAL_BOOKS = BOOKS.length;
export const TOTAL_CHAPTERS = BOOKS.reduce((a, b) => a + b.chapterCount, 0);
export const TOTAL_VERSES = BOOKS.reduce((a, b) => a + b.verseCount, 0);

const BY_ID = new Map<string, Book>(BOOKS.map((b) => [b.id, b]));
const BY_OSIS = new Map<string, Book>(BOOKS.map((b) => [b.osis.toLowerCase(), b]));

/** Look up a book by USFM id ("JHN"). Case-insensitive. */
export function getBook(id: BookId): Book | undefined {
  return BY_ID.get(id.toUpperCase());
}

/** Look up a book by USFM id and throw when it does not exist. */
export function mustBook(id: BookId): Book {
  const b = getBook(id);
  if (!b) throw new Error(`Unknown book: ${id}`);
  return b;
}

/** Look up a book by OSIS id ("1Cor"). Case-insensitive. */
export function getBookByOsis(osis: string): Book | undefined {
  return BY_OSIS.get(osis.toLowerCase());
}

export function booksInGroup(group: BookGroup): Book[] {
  return BOOKS.filter((b) => b.group === group);
}

export function booksInTestament(t: Testament): Book[] {
  return BOOKS.filter((b) => b.testament === t);
}

// ───────────────────────────── chapter keys ─────────────────────────────

export function chapterKey(bookId: BookId, chapter: number): ChapterKey {
  return `${bookId}.${chapter}`;
}

export interface ChapterRef {
  book: Book;
  chapter: number;
}

/** Parse "JHN.3" → { book, chapter }. Returns undefined for unknown/out-of-range keys. */
export function parseChapterKey(key: ChapterKey): ChapterRef | undefined {
  const dot = key.lastIndexOf('.');
  if (dot < 0) return undefined;
  const book = getBook(key.slice(0, dot));
  const chapter = Number(key.slice(dot + 1));
  if (!book || !Number.isInteger(chapter) || chapter < 1 || chapter > book.chapterCount) return undefined;
  return { book, chapter };
}

/** Number of verses in a chapter (BSB versification). 0 when out of range. */
export function versesInChapter(bookId: BookId, chapter: number): number {
  return getBook(bookId)?.verses[chapter - 1] ?? 0;
}

/** Verse weight of a chapter key — used for verse-weighted "% of the Bible read". */
export function chapterVerseCount(key: ChapterKey): number {
  const ref = parseChapterKey(key);
  return ref ? ref.book.verses[ref.chapter - 1] : 0;
}

/** Reflective reading pace used for every "min read" in the app. */
export const WORDS_PER_MINUTE = 180;

/** Words in a chapter of the Berean Standard Bible (scripts/build-chapter-words.py). 0 when out of range. */
export function chapterWords(key: ChapterKey): number {
  const ref = parseChapterKey(key);
  return ref ? ((chapterWordCounts as number[][])[ref.book.index]?.[ref.chapter - 1] ?? 0) : 0;
}

/** Whole minutes to read a chapter (BSB), minimum 1 — the same rounding as readingMinutes. */
export function chapterMinutes(key: ChapterKey): number {
  return Math.max(1, Math.round(chapterWords(key) / WORDS_PER_MINUTE));
}

/** Every chapter key in canonical order (length 1189). */
export const ALL_CHAPTER_KEYS: ChapterKey[] = BOOKS.flatMap((b) =>
  b.verses.map((_, i) => chapterKey(b.id, i + 1)),
);

export function chapterOrd(bookId: BookId, chapter: number): number {
  return mustBook(bookId).firstChapterOrd + chapter - 1;
}

export function chapterFromOrd(ord: number): ChapterRef {
  const key = ALL_CHAPTER_KEYS[ord];
  const ref = key ? parseChapterKey(key) : undefined;
  if (!ref) throw new Error(`Bad chapter ordinal: ${ord}`);
  return ref;
}

/** The chapter after this one in canonical order (wraps book boundaries); undefined after Revelation 22. */
export function nextChapter(bookId: BookId, chapter: number): ChapterRef | undefined {
  const ord = chapterOrd(bookId, chapter) + 1;
  return ord < TOTAL_CHAPTERS ? chapterFromOrd(ord) : undefined;
}

/** The chapter before this one in canonical order; undefined before Genesis 1. */
export function prevChapter(bookId: BookId, chapter: number): ChapterRef | undefined {
  const ord = chapterOrd(bookId, chapter) - 1;
  return ord >= 0 ? chapterFromOrd(ord) : undefined;
}

// ───────────────────────────── verse ordinals ─────────────────────────────

/** Per book: cumulative verse offset of each chapter within the book. */
const CHAPTER_OFFSETS: number[][] = BOOKS.map((b) => {
  const offs: number[] = [];
  let n = 0;
  for (const v of b.verses) {
    offs.push(n);
    n += v;
  }
  return offs;
});

export interface VerseRef {
  /** 0..65 */
  bookIndex: number;
  bookId: BookId;
  chapter: number;
  verse: number;
}

/** (bookIndex, chapter, verse) → global verse ordinal 0..31101. Returns -1 when out of range. */
export function verseOrd(bookIndex: number, chapter: number, verse: number): number {
  const b = BOOKS[bookIndex];
  if (!b || chapter < 1 || chapter > b.chapterCount) return -1;
  if (verse < 1 || verse > b.verses[chapter - 1]) return -1;
  return b.firstVerseOrd + CHAPTER_OFFSETS[bookIndex][chapter - 1] + verse - 1;
}

/** Global verse ordinal → (book, chapter, verse). */
export function verseFromOrd(ord: number): VerseRef {
  if (!Number.isInteger(ord) || ord < 0 || ord >= TOTAL_VERSES) throw new Error(`Bad verse ordinal: ${ord}`);
  // binary search over books
  let lo = 0;
  let hi = BOOKS.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (BOOKS[mid].firstVerseOrd <= ord) lo = mid;
    else hi = mid - 1;
  }
  const b = BOOKS[lo];
  const within = ord - b.firstVerseOrd;
  const offs = CHAPTER_OFFSETS[lo];
  let cl = 0;
  let ch = offs.length - 1;
  while (cl < ch) {
    const mid = (cl + ch + 1) >> 1;
    if (offs[mid] <= within) cl = mid;
    else ch = mid - 1;
  }
  return { bookIndex: lo, bookId: b.id, chapter: cl + 1, verse: within - offs[cl] + 1 };
}

/** First verse ordinal of a chapter. */
export function chapterFirstVerseOrd(bookIndex: number, chapter: number): number {
  return BOOKS[bookIndex].firstVerseOrd + CHAPTER_OFFSETS[bookIndex][chapter - 1];
}

// ───────────────────────────── formatting ─────────────────────────────

/** Books whose single chapter is conventionally omitted when citing verses ("Jude 3"). */
export function isSingleChapterBook(book: Book): boolean {
  return book.chapterCount === 1;
}

/** "Psalm 23" / "John 3" (Psalms is singularised for a single chapter). */
export function formatChapter(bookId: BookId, chapter: number, opts: { short?: boolean } = {}): string {
  const b = mustBook(bookId);
  const name = opts.short ? b.abbr : b.id === 'PSA' ? 'Psalm' : b.name;
  return `${name} ${chapter}`;
}

/** "John 3:16" or "John 3:16–18" (end verse optional, same chapter). */
export function formatVerse(
  bookId: BookId,
  chapter: number,
  verse: number,
  endVerse?: number,
  opts: { short?: boolean } = {},
): string {
  const base = `${formatChapter(bookId, chapter, opts)}:${verse}`;
  return endVerse && endVerse > verse ? `${base}–${endVerse}` : base;
}

/** Format a global verse ordinal (or an inclusive ordinal range) as a human reference. */
export function formatOrd(startOrd: number, endOrd: number = startOrd, opts: { short?: boolean } = {}): string {
  const a = verseFromOrd(startOrd);
  if (endOrd <= startOrd) return formatVerse(a.bookId, a.chapter, a.verse, undefined, opts);
  const b = verseFromOrd(endOrd);
  if (a.bookIndex === b.bookIndex && a.chapter === b.chapter) {
    return formatVerse(a.bookId, a.chapter, a.verse, b.verse, opts);
  }
  if (a.bookIndex === b.bookIndex) {
    return `${formatVerse(a.bookId, a.chapter, a.verse, undefined, opts)}–${b.chapter}:${b.verse}`;
  }
  return `${formatVerse(a.bookId, a.chapter, a.verse, undefined, opts)} – ${formatVerse(b.bookId, b.chapter, b.verse, undefined, opts)}`;
}
