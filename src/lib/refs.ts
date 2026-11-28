/**
 * Scripture reference parsing: turns what people type ("jn 3:16", "1 cor 13", "Ps 23:1-4",
 * "Romans 8:28–30", "Gen.1.1", "1Cor.13.4-1Cor.13.7") into canonical coordinates.
 */
import {
  BOOKS,
  getBookByOsis,
  verseOrd,
  chapterFirstVerseOrd,
  formatOrd,
  type Book,
} from './canon';

export interface ParsedRef {
  book: Book;
  /** 1-based chapter; undefined when only a book was named ("Romans") */
  chapter?: number;
  /** 1-based verse; undefined for whole-chapter references */
  verse?: number;
  /** inclusive end (may be in a later chapter of the same book) */
  endChapter?: number;
  endVerse?: number;
  /** inclusive global verse-ordinal range covered by the reference */
  startOrd: number;
  endOrd: number;
  /** Normalised display string, e.g. "John 3:16–18" */
  label: string;
}

/** Extra aliases per USFM id (lower-case, no periods). Full names, abbr and OSIS are added automatically. */
const EXTRA_ALIASES: Record<string, string[]> = {
  GEN: ['ge', 'gn'],
  EXO: ['ex', 'exo'],
  LEV: ['le', 'lv'],
  NUM: ['nu', 'nm', 'nb'],
  DEU: ['dt', 'de', 'deu'],
  JOS: ['jos', 'jsh'],
  JDG: ['jdg', 'jg', 'jdgs', 'judg'],
  RUT: ['rth', 'ru', 'rut'],
  '1SA': ['1 sa', '1sa', '1 s', '1s', '1 sm', '1sm', '1 samuel', 'i samuel', 'i sam', 'first samuel', '1st samuel'],
  '2SA': ['2 sa', '2sa', '2 s', '2s', '2 sm', '2sm', '2 samuel', 'ii samuel', 'ii sam', 'second samuel', '2nd samuel'],
  '1KI': ['1 ki', '1ki', '1 k', '1k', '1 kgs', '1 kin', 'i kings', 'i kgs', 'first kings', '1st kings'],
  '2KI': ['2 ki', '2ki', '2 k', '2k', '2 kgs', '2 kin', 'ii kings', 'ii kgs', 'second kings', '2nd kings'],
  '1CH': ['1 ch', '1ch', '1 chr', '1 chron', '1chron', 'i chronicles', 'i chr', 'first chronicles', '1st chronicles'],
  '2CH': ['2 ch', '2ch', '2 chr', '2 chron', '2chron', 'ii chronicles', 'ii chr', 'second chronicles', '2nd chronicles'],
  EZR: ['ezr', 'ez'],
  NEH: ['ne'],
  EST: ['est', 'es'],
  JOB: ['jb'],
  PSA: ['psalm', 'psalms', 'ps', 'psa', 'pss', 'psm', 'pslm'],
  PRO: ['pr', 'prv', 'pro', 'proverb'],
  ECC: ['ec', 'ecc', 'eccles', 'qoh', 'ecclesiastes'],
  SNG: ['song of songs', 'songs', 'sos', 'so', 'canticles', 'canticle of canticles', 'song', 'sng', 'ss'],
  ISA: ['is'],
  JER: ['je', 'jr'],
  LAM: ['la'],
  EZK: ['eze', 'ezk', 'ezek'],
  DAN: ['da', 'dn'],
  HOS: ['ho'],
  JOL: ['jl', 'jol', 'joe'],
  AMO: ['am', 'amo'],
  OBA: ['ob', 'oba', 'obad'],
  JON: ['jnh', 'jon'],
  MIC: ['mc', 'mic'],
  NAM: ['na', 'nam', 'nah'],
  HAB: ['hb'],
  ZEP: ['zp', 'zep', 'zeph'],
  HAG: ['hg'],
  ZEC: ['zc', 'zec', 'zech'],
  MAL: ['ml'],
  MAT: ['mt', 'mat', 'matt'],
  MRK: ['mk', 'mr', 'mrk', 'mar'],
  LUK: ['lk', 'luk', 'lu'],
  JHN: ['jn', 'jhn', 'joh'],
  ACT: ['ac', 'act', 'acts of the apostles'],
  ROM: ['ro', 'rm'],
  '1CO': ['1 co', '1co', '1 cor', 'i corinthians', 'i cor', 'first corinthians', '1st corinthians'],
  '2CO': ['2 co', '2co', '2 cor', 'ii corinthians', 'ii cor', 'second corinthians', '2nd corinthians'],
  GAL: ['ga'],
  EPH: ['ep', 'ephes'],
  PHP: ['php', 'pp', 'phil', 'philip'],
  COL: ['co'],
  '1TH': ['1 th', '1th', '1 thes', '1 thess', '1thes', 'i thessalonians', 'i thess', 'first thessalonians', '1st thessalonians'],
  '2TH': ['2 th', '2th', '2 thes', '2 thess', '2thes', 'ii thessalonians', 'ii thess', 'second thessalonians', '2nd thessalonians'],
  '1TI': ['1 ti', '1ti', '1 tim', 'i timothy', 'i tim', 'first timothy', '1st timothy'],
  '2TI': ['2 ti', '2ti', '2 tim', 'ii timothy', 'ii tim', 'second timothy', '2nd timothy'],
  TIT: ['tit', 'ti'],
  PHM: ['phm', 'philem', 'pm', 'phlm'],
  HEB: ['he'],
  JAS: ['jas', 'jm', 'jam'],
  '1PE': ['1 pe', '1pe', '1 pet', '1 pt', '1pt', 'i peter', 'i pet', 'first peter', '1st peter'],
  '2PE': ['2 pe', '2pe', '2 pet', '2 pt', '2pt', 'ii peter', 'ii pet', 'second peter', '2nd peter'],
  '1JN': ['1 jn', '1jn', '1 jo', '1 joh', '1 john', 'i john', 'first john', '1st john'],
  '2JN': ['2 jn', '2jn', '2 jo', '2 joh', '2 john', 'ii john', 'second john', '2nd john'],
  '3JN': ['3 jn', '3jn', '3 jo', '3 joh', '3 john', 'iii john', 'third john', '3rd john'],
  JUD: ['jud', 'jd'],
  REV: ['re', 'rv', 'revelations', 'apocalypse', 'the revelation'],
};

function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const ALIAS = new Map<string, Book>();
for (const b of BOOKS) {
  const names = [b.name, b.abbr, b.osis, b.id, ...(EXTRA_ALIASES[b.id] ?? [])];
  for (const n of names) {
    const k = norm(n);
    if (!ALIAS.has(k)) ALIAS.set(k, b);
    // also the squashed variant: "1 cor" → "1cor"
    const squashed = k.replace(/\s+/g, '');
    if (!ALIAS.has(squashed)) ALIAS.set(squashed, b);
  }
}

/** Resolve a book name / abbreviation ("1 cor", "Psalm", "Jn", "song of songs"). */
export function findBook(name: string): Book | undefined {
  const k = norm(name);
  if (!k) return undefined;
  return ALIAS.get(k) ?? ALIAS.get(k.replace(/\s+/g, ''));
}

/** Every known alias (normalised) → book. Useful for autocomplete. */
export function bookAliases(): ReadonlyMap<string, Book> {
  return ALIAS;
}

/** Books whose name or alias starts with the typed prefix, canonical order, de-duplicated. */
export function suggestBooks(prefix: string, limit = 8): Book[] {
  const k = norm(prefix);
  if (!k) return [];
  const seen = new Set<number>();
  const out: Book[] = [];
  // prefer full-name prefix matches first
  for (const b of BOOKS) {
    if (norm(b.name).startsWith(k)) {
      seen.add(b.index);
      out.push(b);
    }
  }
  for (const [alias, b] of ALIAS) {
    if (!seen.has(b.index) && alias.startsWith(k)) {
      seen.add(b.index);
      out.push(b);
    }
  }
  return out.sort((a, b) => a.index - b.index).slice(0, limit);
}

function finish(
  book: Book,
  chapter?: number,
  verse?: number,
  endChapter?: number,
  endVerse?: number,
): ParsedRef | undefined {
  if (chapter === undefined) {
    const startOrd = book.firstVerseOrd;
    const endOrd = book.firstVerseOrd + book.verseCount - 1;
    return { book, startOrd, endOrd, label: book.name };
  }
  if (chapter < 1 || chapter > book.chapterCount) return undefined;
  const maxV = book.verses[chapter - 1];
  if (verse === undefined) {
    // whole chapter, or chapter range "Ps 1-3"
    const ec = endChapter && endChapter > chapter ? Math.min(endChapter, book.chapterCount) : chapter;
    const startOrd = chapterFirstVerseOrd(book.index, chapter);
    const endOrd = chapterFirstVerseOrd(book.index, ec) + book.verses[ec - 1] - 1;
    const name = book.id === 'PSA' ? (ec > chapter ? 'Psalms' : 'Psalm') : book.name;
    const label = ec > chapter ? `${name} ${chapter}–${ec}` : `${name} ${chapter}`;
    return { book, chapter, endChapter: ec > chapter ? ec : undefined, startOrd, endOrd, label };
  }
  if (verse < 1 || verse > maxV) return undefined;
  const startOrd = verseOrd(book.index, chapter, verse);
  let ec = endChapter ?? chapter;
  let ev = endVerse ?? verse;
  if (ec < chapter || ec > book.chapterCount) ec = chapter;
  ev = Math.min(ev, book.verses[ec - 1]);
  let endOrd = verseOrd(book.index, ec, ev);
  if (endOrd < startOrd) {
    endOrd = startOrd;
    ec = chapter;
    ev = verse;
  }
  const isRange = endOrd > startOrd;
  return {
    book,
    chapter,
    verse,
    endChapter: isRange && ec !== chapter ? ec : undefined,
    endVerse: isRange ? ev : undefined,
    startOrd,
    endOrd,
    label: formatOrd(startOrd, endOrd),
  };
}

// "John 3:16-18", "1 cor 13", "Ps 23:1–4", "Gen 1:1-2:3", "Jude 3", "Romans"
const HUMAN =
  /^\s*((?:[1-3]|i{1,3}|first|second|third|1st|2nd|3rd)?\s*[a-z][a-z .]*?)\.?\s*(?:(\d{1,3})(?:\s*[:.,v]\s*(\d{1,3}))?(?:\s*[-–—]\s*(\d{1,3})(?:\s*[:.]\s*(\d{1,3}))?)?)?\s*$/i;

// OSIS: "John.3.16", "John.3.16-John.3.18", "Ps.23", "1Cor.13.4-1Cor.13.7"
const OSIS = /^\s*([1-3]?[A-Za-z]+)\.(\d{1,3})(?:\.(\d{1,3}))?(?:-([1-3]?[A-Za-z]+)\.(\d{1,3})(?:\.(\d{1,3}))?)?\s*$/;

/** Parse an OSIS reference or range as used by OpenBible data ("Rom.13.8-Rom.13.10"). */
export function parseOsis(input: string): ParsedRef | undefined {
  const m = OSIS.exec(input);
  if (!m) return undefined;
  const book = getBookByOsis(m[1]);
  if (!book) return undefined;
  const chapter = Number(m[2]);
  const verse = m[3] ? Number(m[3]) : undefined;
  if (m[4]) {
    const endBook = getBookByOsis(m[4]);
    if (!endBook || endBook.index !== book.index) {
      // cross-book ranges are rare; clamp to the first verse/chapter
      return finish(book, chapter, verse);
    }
    const endChapter = Number(m[5]);
    const endVerse = m[6] ? Number(m[6]) : undefined;
    if (verse === undefined) return finish(book, chapter, undefined, endChapter);
    return finish(book, chapter, verse, endChapter, endVerse ?? book.verses[endChapter - 1]);
  }
  return finish(book, chapter, verse);
}

/**
 * Parse a human-typed reference. Returns undefined when the text is not a reference
 * (so callers can fall through to a normal search).
 */
export function parseReference(input: string): ParsedRef | undefined {
  const text = input.trim();
  if (!text || text.length > 60) return undefined;
  const osis = parseOsis(text);
  if (osis) return osis;
  const m = HUMAN.exec(text);
  if (!m) return undefined;
  const book = findBook(m[1]);
  if (!book) return undefined;
  const n1 = m[2] ? Number(m[2]) : undefined;
  const n2 = m[3] ? Number(m[3]) : undefined;
  const n3 = m[4] ? Number(m[4]) : undefined;
  const n4 = m[5] ? Number(m[5]) : undefined;
  if (n1 === undefined) return finish(book);
  // Single-chapter books: "Jude 3" means verse 3, "Jude 3-5" verses 3–5.
  if (book.chapterCount === 1 && n2 === undefined) {
    if (n1 === 1 && n3 === undefined) return finish(book, 1);
    return finish(book, 1, n1, 1, n3 ?? n1);
  }
  if (n2 === undefined) {
    // "Ps 23" or chapter range "Ps 1-3"
    return finish(book, n1, undefined, n3);
  }
  if (n3 === undefined) return finish(book, n1, n2);
  if (n4 === undefined) return finish(book, n1, n2, n1, n3); // 3:16-18
  return finish(book, n1, n2, n3, n4); // 1:1-2:3
}
