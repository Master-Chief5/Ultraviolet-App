/**
 * "Jump to" suggestions: turns whatever is typed ("jn 3:16", "ps 23", "rom", "1 j", "j 3")
 * into a short list of places to open. Built on the shared reference parser.
 */
import { formatChapter, type Book, type BookId } from '@/lib/canon';
import { parseReference, suggestBooks, type ParsedRef } from '@/lib/refs';

export type JumpKind = 'book' | 'chapter' | 'verse';

export interface JumpTarget {
  kind: JumpKind;
  bookId: BookId;
  /** Present for 'chapter' and 'verse' */
  chapter?: number;
  /** Present for 'verse' */
  verse?: number;
  /** Present for a verse range inside one chapter */
  endVerse?: number;
  /** "John 3:16–18", "Psalm 23", "Romans" */
  label: string;
  /** "Gospels · 21 chapters", "36 verses", "Verse in John 3" */
  hint: string;
  /** Stable key for lists */
  key: string;
}

function chapters(book: Book): string {
  return `${book.chapterCount} ${book.chapterCount === 1 ? 'chapter' : 'chapters'}`;
}

function fromParsed(ref: ParsedRef): JumpTarget {
  const { book } = ref;
  if (ref.chapter === undefined) {
    return { kind: 'book', bookId: book.id, label: book.name, hint: chapters(book), key: `b:${book.id}` };
  }
  if (ref.verse === undefined) {
    const verses = book.verses[ref.chapter - 1];
    return {
      kind: 'chapter',
      bookId: book.id,
      chapter: ref.chapter,
      // a chapter range ("Ps 1-3") opens at its first chapter
      label: formatChapter(book.id, ref.chapter),
      hint: `${verses} ${verses === 1 ? 'verse' : 'verses'}`,
      key: `c:${book.id}.${ref.chapter}`,
    };
  }
  const sameChapter = ref.endChapter === undefined;
  const endVerse = sameChapter ? ref.endVerse : undefined;
  return {
    kind: 'verse',
    bookId: book.id,
    chapter: ref.chapter,
    verse: ref.verse,
    endVerse,
    label: ref.label,
    hint: `Open ${formatChapter(book.id, ref.chapter)} here`,
    key: `v:${book.id}.${ref.chapter}.${ref.verse}${endVerse ? `-${endVerse}` : ''}`,
  };
}

/** Split "1 cor 13:4" into the part that names a book and the trailing numbers. */
export function splitQuery(query: string): { bookPart: string; numberPart: string } {
  const q = query.trim().replace(/\s+/g, ' ');
  const m = /^((?:[1-3]\s?)?[^\d]*?)\s*(\d[\d\s:.,v–—-]*)?$/i.exec(q);
  if (!m) return { bookPart: q, numberPart: '' };
  return { bookPart: m[1].trim(), numberPart: (m[2] ?? '').trim() };
}

/**
 * Suggestions for the typed text, best first:
 *  1. the exact reference, when the text parses as one;
 *  2. the same numbers applied to every other book the typed name could be a prefix of
 *     ("j 3" → Joshua 3, Judges 3, Job 3 …), or just those books when no number was typed.
 */
export function suggestJumps(query: string, limit = 6): JumpTarget[] {
  const q = query.trim();
  if (!q) return [];
  const out: JumpTarget[] = [];
  const seen = new Set<string>();
  const push = (t: JumpTarget | undefined) => {
    if (!t || seen.has(t.key) || out.length >= limit) return;
    seen.add(t.key);
    out.push(t);
  };

  const exact = parseReference(q);
  if (exact) push(fromParsed(exact));

  const { bookPart, numberPart } = splitQuery(q);
  if (bookPart) {
    for (const book of suggestBooks(bookPart, limit + 2)) {
      if (!numberPart) {
        push({ kind: 'book', bookId: book.id, label: book.name, hint: chapters(book), key: `b:${book.id}` });
        continue;
      }
      const ref = parseReference(`${book.name} ${numberPart}`);
      if (ref && ref.book.id === book.id) push(fromParsed(ref));
    }
  }
  return out;
}
