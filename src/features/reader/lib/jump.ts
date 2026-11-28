/** "Jump to" suggestions for the Bible page: a parsed reference first, then matching books. */
import { formatChapter, type Book } from '@/lib/canon';
import { parseReference, suggestBooks } from '@/lib/refs';

export type JumpSuggestion =
  | { kind: 'passage'; id: string; label: string; bookId: string; chapter: number; verse?: number; endVerse?: number }
  | { kind: 'book'; id: string; label: string; book: Book };

export function jumpSuggestions(query: string, limit = 6): JumpSuggestion[] {
  const q = query.trim();
  if (!q) return [];
  const out: JumpSuggestion[] = [];
  const ref = parseReference(q);
  if (ref && ref.chapter) {
    const sameChapter = !ref.endChapter || ref.endChapter === ref.chapter;
    out.push({
      kind: 'passage',
      id: `p-${ref.book.id}-${ref.chapter}-${ref.verse ?? 0}`,
      label: ref.verse ? ref.label : formatChapter(ref.book.id, ref.chapter),
      bookId: ref.book.id,
      chapter: ref.chapter,
      verse: ref.verse,
      endVerse: ref.verse && sameChapter && ref.endVerse && ref.endVerse > ref.verse ? ref.endVerse : undefined,
    });
  }
  const books = ref && !ref.chapter ? [ref.book, ...suggestBooks(q, limit)] : ref ? [] : suggestBooks(q, limit);
  const seen = new Set<string>();
  for (const b of books) {
    if (seen.has(b.id)) continue;
    seen.add(b.id);
    out.push({ kind: 'book', id: `b-${b.id}`, label: b.name, book: b });
  }
  return out.slice(0, limit);
}
