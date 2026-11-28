/**
 * Query-language parser (see QUERY_SYNTAX in types.ts).
 *
 *   words  "phrases"  -excluded  -"excluded phrase"  a OR b  a | b  prefix*  in:scope  in:"song of songs"
 */
import { BOOKS, GROUPS, type BookGroup } from '../lib/canon';
import { findBook } from '../lib/refs';
import { isStopWord, tokenize } from './text';

export interface QueryWord {
  /** folded surface form */
  word: string;
  stem: string;
  stop: boolean;
  /** trailing * : any word starting with `word` */
  prefix: boolean;
}

export type QueryAtom =
  | { type: 'word'; word: QueryWord }
  | { type: 'phrase'; words: QueryWord[]; text: string };

export interface ParsedQuery {
  raw: string;
  /** AND of clauses; each clause is an OR of atoms */
  clauses: QueryAtom[][];
  excluded: QueryAtom[];
  /** allowed book indexes from in: scopes (null = no scope) */
  books: number[] | null;
  scopeLabels: string[];
  unknownScopes: string[];
  /** positive words in order (phrases included) without operators — for topics and embeddings */
  freeText: string;
  /** the query used quotes, OR, exclusions or wildcards */
  hasOperators: boolean;
}

/** Longest query we look at (characters). */
export const MAX_QUERY_CHARS = 500;
/** Most words/phrases we evaluate. */
export const MAX_QUERY_ATOMS = 24;

const GROUP_ALIASES: Record<string, BookGroup[]> = {
  law: ['law'], torah: ['law'], pentateuch: ['law'],
  history: ['history'], historical: ['history'],
  wisdom: ['wisdom'], poetry: ['wisdom'], poetic: ['wisdom'],
  prophets: ['major-prophets', 'minor-prophets'], prophecy: ['major-prophets', 'minor-prophets'],
  'major prophets': ['major-prophets'], major: ['major-prophets'],
  'minor prophets': ['minor-prophets'], minor: ['minor-prophets'], 'the twelve': ['minor-prophets'],
  gospels: ['gospels'], gospel: ['gospels'],
  paul: ['paul'], pauline: ['paul'], 'letters of paul': ['paul'], 'paul letters': ['paul'],
  letters: ['paul', 'general-letters'], epistles: ['paul', 'general-letters'],
  'general letters': ['general-letters'], general: ['general-letters'], 'general epistles': ['general-letters'],
};

/** Resolve an in: value to book indexes and a display label. */
export function resolveScope(value: string): { books: number[]; label: string } | undefined {
  const v = value
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!v) return undefined;
  if (['ot', 'old', 'old testament', 'oldtestament'].includes(v)) {
    return { books: BOOKS.filter((b) => b.testament === 'OT').map((b) => b.index), label: 'Old Testament' };
  }
  if (['nt', 'new', 'new testament', 'newtestament'].includes(v)) {
    return { books: BOOKS.filter((b) => b.testament === 'NT').map((b) => b.index), label: 'New Testament' };
  }
  const groups = GROUP_ALIASES[v] ?? GROUPS.filter((g) => g.id === v.replace(/ /g, '-')).map((g) => g.id);
  if (groups.length) {
    const label = groups.length === 1 ? GROUPS.find((g) => g.id === groups[0])!.name : titleWords(v);
    return { books: BOOKS.filter((b) => groups.includes(b.group)).map((b) => b.index), label };
  }
  const book = findBook(v);
  if (book) return { books: [book.index], label: book.name };
  return undefined;
}

function titleWords(s: string): string {
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

function toWords(text: string): QueryWord[] {
  return tokenize(text).map((t) => ({ word: t.word, stem: t.stem, stop: isStopWord(t.word), prefix: false }));
}

const OPEN_QUOTE = /["“”„«»]/;

/** Parse a query string. Never throws; unknown syntax is treated as words. */
export function parseQuery(input: string): ParsedQuery {
  const raw = (input ?? '').slice(0, MAX_QUERY_CHARS);
  const clauses: QueryAtom[][] = [];
  const excluded: QueryAtom[] = [];
  let scopeBooks: Set<number> | null = null;
  const scopeLabels: string[] = [];
  const unknownScopes: string[] = [];
  const free: string[] = [];
  let hasOperators = false;
  let pendingOr = false;
  let atoms = 0;

  const s = raw;
  let i = 0;
  const n = s.length;

  const readQuoted = (): string => {
    // s[i] is a quote
    i++;
    const start = i;
    while (i < n && !OPEN_QUOTE.test(s[i])) i++;
    const text = s.slice(start, i);
    if (i < n) i++;
    return text;
  };
  const readRun = (): string => {
    const start = i;
    while (i < n && !/\s/.test(s[i]) && !OPEN_QUOTE.test(s[i])) i++;
    return s.slice(start, i);
  };
  const push = (atom: QueryAtom) => {
    if (atoms >= MAX_QUERY_ATOMS) return;
    atoms++;
    if (pendingOr && clauses.length) clauses[clauses.length - 1].push(atom);
    else clauses.push([atom]);
    pendingOr = false;
  };

  while (i < n) {
    const c = s[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    // exclusion
    if ((c === '-' || c === '!') && i + 1 < n && !/\s/.test(s[i + 1]) && (i === 0 || /\s/.test(s[i - 1]))) {
      i++;
      if (OPEN_QUOTE.test(s[i])) {
        const words = toWords(readQuoted());
        if (words.length) excluded.push(words.length === 1 ? { type: 'word', word: words[0] } : phraseAtom(words));
      } else {
        const run = readRun();
        const words = toWords(run.replace(/\*$/, ''));
        if (words.length === 1) excluded.push({ type: 'word', word: { ...words[0], prefix: run.endsWith('*') } });
        else if (words.length > 1) excluded.push(phraseAtom(words));
      }
      hasOperators = true;
      continue;
    }
    if (OPEN_QUOTE.test(c)) {
      const text = readQuoted();
      const words = toWords(text);
      if (words.length === 1) push({ type: 'word', word: words[0] });
      else if (words.length > 1) push(phraseAtom(words));
      if (words.length) {
        free.push(words.map((w) => w.word).join(' '));
        hasOperators = true;
      }
      continue;
    }
    // in: scope
    if (/^in:/i.test(s.slice(i, i + 3))) {
      i += 3;
      const value = OPEN_QUOTE.test(s[i] ?? '') ? readQuoted() : readRun();
      const scope = resolveScope(value);
      if (scope) {
        const set = new Set(scope.books);
        const prev = scopeBooks as Set<number> | null;
        scopeBooks = prev ? new Set([...prev].filter((b: number) => set.has(b))) : set;
        scopeLabels.push(scope.label);
      } else if (value.trim()) {
        unknownScopes.push(value.trim());
      }
      continue;
    }
    const run = readRun();
    if (run === 'OR' || run === '|' || run === '||') {
      if (clauses.length) pendingOr = true;
      hasOperators = true;
      continue;
    }
    if (run === 'AND' || run === '&&' || run === '&' || run === '+') continue;
    const prefix = /\*+$/.test(run);
    const words = toWords(run.replace(/\*+$/, '').replace(/^\+/, ''));
    if (!words.length) continue;
    if (prefix) {
      hasOperators = true;
      const last = words.length - 1;
      words.forEach((w, k) => {
        push({ type: 'word', word: k === last && w.word.length >= 2 ? { ...w, prefix: true } : w });
      });
    } else {
      words.forEach((w) => push({ type: 'word', word: w }));
    }
    free.push(words.map((w) => w.word).join(' '));
  }

  return {
    raw,
    clauses,
    excluded,
    books: scopeBooks ? [...scopeBooks].sort((a, b) => a - b) : null,
    scopeLabels,
    unknownScopes,
    freeText: free.join(' '),
    hasOperators,
  };
}

function phraseAtom(words: QueryWord[]): QueryAtom {
  return { type: 'phrase', words, text: words.map((w) => w.word).join(' ') };
}

/** Every positive word of the query in order (phrase words included) — used for phrase mode. */
export function positiveWords(q: ParsedQuery): QueryWord[] {
  const out: QueryWord[] = [];
  for (const clause of q.clauses) {
    for (const a of clause) {
      if (a.type === 'word') out.push(a.word);
      else out.push(...a.words);
    }
  }
  return out;
}
