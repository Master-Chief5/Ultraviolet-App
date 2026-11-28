/**
 * How a chapter is set on the page: verse-per-line for poetry, flowing paragraphs for
 * everything else, plus the opening flourish (drop cap + lead-in words).
 * The Bible data has no paragraph or line markup, so these are typographic choices only.
 */
import type { Book } from '@/lib/canon';

export interface VerseLike {
  n: number;
  text: string;
}

/** Books set one verse per line: Job, Psalms, Proverbs, Ecclesiastes, Song of Solomon and Lamentations. */
export function isPoetry(book: Pick<Book, 'id' | 'group'>): boolean {
  return book.group === 'wisdom' || book.id === 'LAM';
}

const SENTENCE_END = /[.!?]["'”’)\]]*$/;
/** Words that commonly open a new movement in narrative and letters. */
const OPENERS =
  /^["'“‘(]*(Now|Then|After|Afterward|When|Meanwhile|Later|So|Therefore|Finally|Brothers|In those days|At that time|On the|The next day|One day|Some time later|This is|These are|But now|For this reason|In the same way)\b/;

export interface ParagraphOptions {
  /** Never break before a paragraph has this many words */
  minWords?: number;
  /** Break at the next sentence end once a paragraph is this long */
  softWords?: number;
}

function words(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

/**
 * Group verses into reading paragraphs. A paragraph ends after a verse that closes a sentence
 * once it is long enough — sooner when the next verse opens with a narrative marker ("Then…",
 * "After this…"). Every verse lands in exactly one paragraph and order is preserved.
 */
export function paragraphs<T extends VerseLike>(verses: readonly T[], opts: ParagraphOptions = {}): T[][] {
  const minWords = opts.minWords ?? 60;
  const softWords = opts.softWords ?? 115;
  const out: T[][] = [];
  let current: T[] = [];
  let count = 0;
  verses.forEach((verse, i) => {
    current.push(verse);
    count += words(verse.text);
    const next = verses[i + 1];
    if (!next) return;
    if (!SENTENCE_END.test(verse.text.trim())) return;
    if (count < minWords) return;
    if (count >= softWords || OPENERS.test(next.text)) {
      out.push(current);
      current = [];
      count = 0;
    }
  });
  if (current.length) out.push(current);
  return out;
}

export interface Lead {
  /** Opening punctuation before the first letter (“ ‘ etc.), may be empty */
  open: string;
  /** The first letter, set as a drop cap */
  cap: string;
  /** The rest of the opening words, set in spaced capitals */
  lead: string;
  /** Everything after the lead-in */
  rest: string;
}

/**
 * Split the first verse of a chapter into drop cap + lead-in + rest.
 * The lead-in is the first few words (up to `maxWords` / `maxChars`) and stops early at
 * punctuation so a clause is never cut in half. Returns undefined when the text does not start
 * with a letter (after optional opening quotes) — the caller then renders it plainly.
 */
export function splitLead(text: string, maxWords = 3, maxChars = 18): Lead | undefined {
  const m = /^(["'“‘(]*)(\p{L})/u.exec(text);
  if (!m) return undefined;
  const open = m[1];
  const cap = m[2];
  const after = text.slice(m[0].length);
  // the remainder of the first word ('' when that word is a single letter), then whole words
  const firstWord = /^\S*/.exec(after)?.[0] ?? '';
  const following = after.slice(firstWord.length).match(/\s+\S+/g) ?? [];
  const endsClause = (token: string) => /[,.;:!?—–]$/.test(token);
  let end = firstWord.length;
  let wordsTaken = 1; // the word the cap belongs to
  if (!endsClause(firstWord)) {
    for (const token of following) {
      if (wordsTaken >= maxWords || end + token.length > maxChars) break;
      end += token.length;
      wordsTaken++;
      if (endsClause(token)) break;
    }
  }
  return { open, cap, lead: after.slice(0, end), rest: after.slice(end) };
}

/** The 22 stanzas of Psalm 119, one per letter of the Hebrew alphabet (eight verses each). */
export const PSALM_119_STANZAS = [
  'Aleph',
  'Beth',
  'Gimel',
  'Daleth',
  'He',
  'Waw',
  'Zayin',
  'Heth',
  'Teth',
  'Yodh',
  'Kaph',
  'Lamedh',
  'Mem',
  'Nun',
  'Samekh',
  'Ayin',
  'Pe',
  'Tsadhe',
  'Qoph',
  'Resh',
  'Sin and Shin',
  'Taw',
] as const;

/** The stanza heading that sits above a verse, if any (only Psalm 119 has them). */
export function stanzaHeading(bookId: string, chapter: number, verse: number): string | undefined {
  if (bookId !== 'PSA' || chapter !== 119) return undefined;
  if (verse < 1 || (verse - 1) % 8 !== 0) return undefined;
  return PSALM_119_STANZAS[(verse - 1) / 8];
}
