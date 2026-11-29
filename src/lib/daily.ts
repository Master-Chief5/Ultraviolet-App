/**
 * The daily draw: one random chapter per day, stable for that day, preferring chapters
 * that have not been read yet so that — a day at a time — the whole of Scripture is covered.
 */
import { BOOKS, chapterKey, chapterMinutes, type Book, type ChapterKey } from './canon';
import type { DayKey } from './dates';
import { seededRandom, pick } from './rng';

export type ReadingScope =
  | 'whole'
  | 'ot'
  | 'nt'
  | 'law'
  | 'history'
  | 'wisdom'
  | 'prophets'
  | 'gospels'
  | 'letters';

export interface ScopeInfo {
  id: ReadingScope;
  name: string;
  blurb: string;
  includes: (book: Book) => boolean;
}

export const SCOPES: ScopeInfo[] = [
  { id: 'whole', name: 'The whole Bible', blurb: 'Genesis to Revelation — all 1,189 chapters', includes: () => true },
  { id: 'nt', name: 'New Testament', blurb: 'Matthew to Revelation', includes: (b) => b.testament === 'NT' },
  { id: 'ot', name: 'Old Testament', blurb: 'Genesis to Malachi', includes: (b) => b.testament === 'OT' },
  { id: 'gospels', name: 'The Gospels', blurb: 'Matthew, Mark, Luke and John', includes: (b) => b.group === 'gospels' },
  {
    id: 'wisdom',
    name: 'Psalms & Wisdom',
    blurb: 'Job, Psalms, Proverbs, Ecclesiastes, Song of Solomon',
    includes: (b) => b.group === 'wisdom',
  },
  {
    id: 'letters',
    name: 'The Letters',
    blurb: 'Romans to Jude',
    includes: (b) => b.group === 'paul' || b.group === 'general-letters',
  },
  {
    id: 'prophets',
    name: 'The Prophets',
    blurb: 'Isaiah to Malachi',
    includes: (b) => b.group === 'major-prophets' || b.group === 'minor-prophets',
  },
  { id: 'law', name: 'The Law', blurb: 'Genesis to Deuteronomy', includes: (b) => b.group === 'law' },
  { id: 'history', name: 'History', blurb: 'Joshua to Esther, and Acts', includes: (b) => b.group === 'history' || b.group === 'acts' },
];

export function scopeInfo(id: ReadingScope): ScopeInfo {
  return SCOPES.find((s) => s.id === id) ?? SCOPES[0];
}

export type ReadingLength = 'short' | 'any' | 'long';

export interface LengthInfo {
  id: ReadingLength;
  /** Short label for compact controls */
  label: string;
  name: string;
  blurb: string;
  includes: (key: ChapterKey) => boolean;
}

/**
 * Reading-length bands, by whole minutes at the app's reading pace (BSB word counts).
 * The thresholds split the 1,189 chapters roughly into thirds: 393 chapters (33%) take about
 * 2 minutes or less, 510 (43%) about 4 minutes or more (286 sit at 3 minutes in between).
 */
export const SHORT_MAX_MINUTES = 2;
export const LONG_MIN_MINUTES = 4;

export const LENGTHS: LengthInfo[] = [
  {
    id: 'short',
    label: 'Shorter',
    name: 'Shorter',
    blurb: `About ${SHORT_MAX_MINUTES} minutes or less`,
    includes: (k) => chapterMinutes(k) <= SHORT_MAX_MINUTES,
  },
  { id: 'any', label: 'Any', name: 'Any length', blurb: 'Any chapter, short or long', includes: () => true },
  {
    id: 'long',
    label: 'Longer',
    name: 'Longer',
    blurb: `About ${LONG_MIN_MINUTES} minutes or more`,
    includes: (k) => chapterMinutes(k) >= LONG_MIN_MINUTES,
  },
];

export function lengthInfo(id: ReadingLength | undefined): LengthInfo {
  return LENGTHS.find((l) => l.id === id) ?? LENGTHS[1];
}

const POOLS = new Map<ReadingScope, ChapterKey[]>();

/** Every chapter key inside a scope, canonical order. */
export function scopeChapters(scope: ReadingScope): ChapterKey[] {
  let pool = POOLS.get(scope);
  if (!pool) {
    const info = scopeInfo(scope);
    pool = BOOKS.filter(info.includes).flatMap((b) => b.verses.map((_, i) => chapterKey(b.id, i + 1)));
    POOLS.set(scope, pool);
  }
  return pool;
}

export interface DrawInput {
  /** Per-install random seed so two people do not get the same sequence */
  seed: number;
  day: DayKey;
  scope: ReadingScope;
  /** Preferred chapter length (default 'any') */
  length?: ReadingLength;
  /** Chapters already read (any source) */
  read: ReadonlySet<ChapterKey> | Record<ChapterKey, unknown>;
  /** 0 for the first draw of the day, 1.. for each "draw another" */
  attempt?: number;
  /** Chapters to avoid (e.g. today's earlier draws, the last few days' readings) */
  avoid?: Iterable<ChapterKey>;
  /** When every chapter in scope has been read: last-read timestamps to prefer the stalest */
  lastRead?: Record<ChapterKey, string | undefined>;
}

function has(read: DrawInput['read'], key: ChapterKey): boolean {
  return read instanceof Set ? read.has(key) : Object.prototype.hasOwnProperty.call(read, key);
}

/**
 * Deterministically draw the chapter for a day.
 *  0. With a length other than 'any': unread chapters in scope and in that band (minus `avoid`).
 *  1. Unread chapters in scope (minus `avoid`) — uniform random.
 *  2. If the scope is finished: the least-recently-read third of the scope (minus `avoid`).
 *  3. Fallback: anything in scope.
 */
export function drawChapter(input: DrawInput): ChapterKey {
  const { seed, day, scope, read, attempt = 0, lastRead, length = 'any' } = input;
  const avoid = new Set(input.avoid ?? []);
  const all = scopeChapters(scope);
  // 'any' keeps the original seed so existing draws are unchanged.
  const rand = length === 'any' ? seededRandom(seed, day, scope, attempt) : seededRandom(seed, day, scope, attempt, length);

  const unread = all.filter((k) => !has(read, k) && !avoid.has(k));
  if (length !== 'any') {
    const band = lengthInfo(length);
    const inBand = unread.filter(band.includes);
    if (inBand.length) return pick(inBand, rand);
  }
  if (unread.length) return pick(unread, rand);

  const unreadAny = all.filter((k) => !has(read, k));
  if (unreadAny.length) return pick(unreadAny, rand);

  // Everything in scope has been read at least once: revisit the stalest chapters first.
  const candidates = all.filter((k) => !avoid.has(k));
  const base = candidates.length ? candidates : all;
  if (lastRead) {
    const sorted = [...base].sort((a, b) => (lastRead[a] ?? '').localeCompare(lastRead[b] ?? ''));
    const stale = sorted.slice(0, Math.max(1, Math.ceil(sorted.length / 3)));
    return pick(stale, rand);
  }
  return pick(base, rand);
}

/** How many times "draw another" may be used per day. */
export const MAX_REROLLS_PER_DAY = 3;

/** Count of unread chapters remaining in a scope. */
export function unreadInScope(scope: ReadingScope, read: DrawInput['read']): number {
  let n = 0;
  for (const k of scopeChapters(scope)) if (!has(read, k)) n++;
  return n;
}
