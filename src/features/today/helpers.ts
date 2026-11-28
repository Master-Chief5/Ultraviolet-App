/**
 * Pure helpers for the Today screen: the pull-quote excerpt, the week strip, "lately",
 * the reflection lookup, the treasury rotation and a few bits of copy.
 * No React, no stores — everything here is unit-tested in helpers.test.ts.
 */
import { GROUPS, parseChapterKey, type Book, type BookId, type ChapterKey } from '@/lib/canon';
import { addDays, dayKey, diffDays, parseDayKey, type DayKey } from '@/lib/dates';
import { seededRandom } from '@/lib/rng';
import type { StreakInfo } from '@/lib/stats';

// ───────────────────────────── pull-quote excerpt ─────────────────────────────

export interface ExcerptVerse {
  n: number;
  text: string;
}

export interface Excerpt {
  /** The quote, ready to show (ends with "…" when it stops mid-thought) */
  text: string;
  /** First and last verse the quote draws from */
  fromVerse: number;
  toVerse: number;
  /** True when the text was cut or stops before the end of a sentence */
  truncated: boolean;
}

export interface ExcerptOptions {
  /** Book the verses belong to — Psalm superscriptions ("A Psalm of David.") are skipped */
  bookId?: BookId;
  /** Keep adding verses until the quote is at least this long (default 150) */
  min?: number;
  /** Never longer than this, ellipsis included (default 210) */
  max?: number;
}

const ELLIPSIS = '…';

/** A sentence that is part of a Psalm's title rather than the psalm itself (BSB, KJV and WEB wording). */
const SUPERSCRIPTION = new RegExp(
  '^(?:' +
    [
      'for the (?:choirmaster|chief musician|director of music)',
      'to the chief musician',
      'an? (?:[a-z]+ )?(?:psalm|song|maskil|miktam|michtam|shiggaion|prayer|petition|poem|contemplation|meditation)\\b',
      '(?:shiggaion|maskil|maschil|miktam|michtam)\\b',
      '(?:of|by) (?:david|solomon|asaph|moses|heman|ethan|the sons of korah)\\b',
      'david[\'’]s psalm',
      'with stringed instruments',
      'according to\\b',
      'to the tune of\\b',
      'set to\\b',
      'on (?:stringed instruments|an instrument|an eight|flutes)',
      'for (?:jeduthun|teaching|remembrance|the flutes|the memorial|a stringed instrument)',
      'to jeduthun',
      'a reminder\\b',
      'to bring (?:to )?remembrance',
      'for the (?:sons of korah|sabbath)',
    ].join('|') +
    ')',
  'i',
);

/** Collapse whitespace and trim. */
export function tidy(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Characters that may trail a sentence's closing punctuation: He said, “Peace.” */
const CLOSERS = '"”’)';

/**
 * Split after any of `enders`, keeping the punctuation (and closing quotes) with its sentence.
 * (A hand-rolled scan rather than a look-behind regex, which older iOS Safari cannot parse.)
 */
function splitAfter(text: string, enders: string): string[] {
  const s = tidy(text);
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    if (!enders.includes(s[i])) continue;
    let j = i + 1;
    while (j < s.length && CLOSERS.includes(s[j])) j++;
    if (j < s.length && s[j] !== ' ') continue;
    out.push(s.slice(start, j));
    start = j + 1;
    i = j;
  }
  if (start < s.length) out.push(s.slice(start));
  return out.filter(Boolean);
}

/** Split into sentences, keeping the closing punctuation (and any closing quote) with each one. */
export function splitSentences(text: string): string[] {
  return splitAfter(text, '.!?');
}

/**
 * Drop the title sentences at the start of a psalm's first verse:
 * "Of David. The LORD is my light…" → "The LORD is my light…".
 * Only sentences that end in a full stop (or a colon, as in "For the choirmaster:") and open
 * with a known title phrase are removed, so real opening lines are never touched. A title that
 * names its author may be followed by one historical note ("When Nathan the prophet came…").
 */
export function stripSuperscription(text: string): string {
  const parts = splitAfter(text, '.:!?');
  let i = 0;
  let named = false;
  while (i < parts.length) {
    const part = parts[i];
    if (SUPERSCRIPTION.test(part) && /[.:]["”’)]*$/.test(part)) {
      if (/\b(?:of|by) david\b/i.test(part)) named = true;
      i++;
      continue;
    }
    if (named && /^(?:when|after) /i.test(part)) {
      i++;
      named = false;
      continue;
    }
    if (i > 0 && /^he said[:,]?$/i.test(part)) {
      i++;
      continue;
    }
    break;
  }
  return parts.slice(i).join(' ');
}

const SENTENCE_END = /[.!?]["”’)]*$/;

function count(text: string, ch: string): number {
  return text.split(ch).length - 1;
}

function trimTail(text: string): string {
  // trailing clause punctuation, dashes and dangling opening quotes read badly before an ellipsis
  return text.replace(/[\s,;:—–\-(“‘"']+$/u, '');
}

/** Cut at the last sentence that ends inside [floor, max]; otherwise at a word boundary with an ellipsis. */
export function cutText(text: string, max: number, floor = Math.round(max * 0.5)): { text: string; truncated: boolean } {
  const clean = tidy(text);
  if (clean.length <= max) return { text: clean, truncated: false };

  let end = -1;
  const re = /[.!?]["”’)]*(?=\s)/g;
  for (let m = re.exec(clean); m; m = re.exec(clean)) {
    const stop = m.index + m[0].length;
    if (stop > max) break;
    if (stop >= floor) end = stop;
  }
  if (end > 0) {
    let out = clean.slice(0, end);
    // a speech that carries on past the cut: trail off rather than leave the quotation hanging open
    if (count(out, '“') > count(out, '”') && out.endsWith('.')) out = out.slice(0, -1) + ELLIPSIS;
    return { text: out, truncated: true };
  }

  const room = max - ELLIPSIS.length;
  let cut = clean.lastIndexOf(' ', room);
  if (cut < Math.min(floor, room) * 0.5) cut = room; // one enormous word: cut it hard
  return { text: trimTail(clean.slice(0, cut)) + ELLIPSIS, truncated: true };
}

/**
 * The opening of a chapter as a pull-quote: whole verses are added until the quote is at least
 * `min` characters long, then it is trimmed to `max` — at the end of a sentence when one falls
 * in range, otherwise at a word boundary with an ellipsis. Empty (omitted) verses are skipped.
 */
export function buildExcerpt(verses: readonly ExcerptVerse[], opts: ExcerptOptions = {}): Excerpt | undefined {
  const { bookId, min = 150, max = 210 } = opts;
  let text = '';
  let fromVerse = 0;
  let toVerse = 0;
  let used = 0;
  let more = false;

  for (let i = 0; i < verses.length; i++) {
    const v = verses[i];
    let t = tidy(v.text ?? '');
    if (t && !text && bookId === 'PSA') t = stripSuperscription(t);
    if (!t) continue;
    if (text.length >= min) {
      more = true;
      break;
    }
    if (!text) fromVerse = v.n;
    text = text ? `${text} ${t}` : t;
    toVerse = v.n;
    used++;
    if (used >= 8) {
      // lists and genealogies: do not string a dozen fragments together
      more = verses.slice(i + 1).some((x) => tidy(x.text ?? ''));
      break;
    }
  }
  if (!text) return undefined;

  if (text.length > max) {
    const cut = cutText(text, max, Math.round(min * 0.6));
    return { text: cut.text, fromVerse, toVerse: lastVerseCovered(verses, fromVerse, toVerse, cut.text, bookId), truncated: true };
  }
  if (SENTENCE_END.test(text)) return { text, fromVerse, toVerse, truncated: false };
  // ends mid-sentence (", " / ";" / no punctuation at all)
  return more
    ? { text: trimTail(text) + ELLIPSIS, fromVerse, toVerse, truncated: true }
    : { text, fromVerse, toVerse, truncated: false };
}

/** After cutting, the quote may no longer reach the last verse that was gathered: find where it really ends. */
function lastVerseCovered(
  verses: readonly ExcerptVerse[],
  fromVerse: number,
  toVerse: number,
  cut: string,
  bookId?: BookId,
): number {
  const budget = cut.replace(/…$/, '').length;
  let len = 0;
  let last = fromVerse;
  let first = true;
  for (const v of verses) {
    if (v.n < fromVerse || v.n > toVerse) continue;
    let t = tidy(v.text ?? '');
    if (first && bookId === 'PSA') t = stripSuperscription(t);
    if (!t) continue;
    first = false;
    if (len >= budget) break;
    last = v.n;
    len += t.length + 1;
  }
  return last;
}

/** A short excerpt of something the user wrote, cut at a word boundary. */
export function clip(text: string, max = 140): string {
  const clean = tidy(text);
  if (clean.length <= max) return clean;
  const room = max - ELLIPSIS.length;
  let cut = clean.lastIndexOf(' ', room);
  if (cut < room * 0.5) cut = room;
  return trimTail(clean.slice(0, cut)) + ELLIPSIS;
}

// ───────────────────────────── title fitting ─────────────────────────────

/** Advance widths (in ems) of the display face, Cormorant 500, for the characters book names use. */
const ADVANCE: Record<string, number> = {
  ' ': 0.234, '\u00a0': 0.234, '1': 0.332, '2': 0.402, '3': 0.391,
  A: 0.706, C: 0.669, D: 0.696, E: 0.542, G: 0.716, H: 0.761, I: 0.335, J: 0.327, K: 0.629, L: 0.537, M: 0.842,
  N: 0.73, O: 0.766, P: 0.541, R: 0.658, S: 0.499, T: 0.56, Z: 0.598,
  a: 0.42, b: 0.512, c: 0.415, d: 0.512, e: 0.411, f: 0.305, g: 0.438, h: 0.502, i: 0.27, k: 0.491, l: 0.261,
  m: 0.768, n: 0.52, o: 0.482, p: 0.511, r: 0.369, s: 0.338, t: 0.338, u: 0.497, v: 0.436, w: 0.675, x: 0.439,
  y: 0.432, z: 0.405,
};

/**
 * Width of a book name in ems of the display face, so the title can be sized to stay on one
 * line whatever the book: font-size = min(max, columnWidth / fitEms(name)). Includes the
 * title's letter-spacing and a few percent of slack — a slightly smaller title beats a break.
 */
export function fitEms(name: string, tracking = -0.012): number {
  let em = 0;
  for (const ch of name) em += (ADVANCE[ch] ?? (/[A-Z]/.test(ch) ? 0.72 : 0.5)) + tracking;
  return Math.max(1, Math.round(em * 1.06 * 100) / 100);
}

/** "1 Thessalonians" → "1 Thessalonians": a book's number never parts from its name. */
export function unbreakable(name: string): string {
  return name.replace(/ /g, ' ');
}

/** The section of the canon a book belongs to: "Wisdom & Poetry". */
export function groupName(book: Book): string {
  return GROUPS.find((g) => g.id === book.group)?.name ?? (book.testament === 'OT' ? 'Old Testament' : 'New Testament');
}

// ───────────────────────────── copy ─────────────────────────────

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}

/** "Good morning", "Munashe" → the greeting line split so the name can be set in gold italics. */
export function greetingParts(greeting: string, name: string): { lead: string; accent: string } {
  const who = tidy(name);
  if (who) return { lead: `${greeting},`, accent: who };
  const cut = greeting.lastIndexOf(' ');
  return cut > 0 ? { lead: greeting.slice(0, cut), accent: greeting.slice(cut + 1) } : { lead: '', accent: greeting };
}

export interface StreakCopy {
  /** Caption under the number: "day streak" */
  unit: string;
  /** One gentle line about where the streak stands */
  hint: string;
}

export function streakCopy(s: Pick<StreakInfo, 'current' | 'longest' | 'today' | 'atRisk' | 'totalDays'>): StreakCopy {
  const unit = 'day streak';
  if (s.atRisk) return { unit, hint: `Read today to keep your ${s.current}-day streak` };
  if (s.today) {
    if (s.current <= 1) return { unit, hint: s.totalDays > 1 ? 'A new streak begins today' : 'Your first day. A good beginning' };
    if (s.current >= s.longest && s.current >= 3) return { unit, hint: `${s.current} days in a row, your longest yet` };
    return { unit, hint: `${s.current} days in a row` };
  }
  if (s.totalDays > 0) return { unit, hint: 'Pick it back up with today’s reading' };
  return { unit, hint: 'Your journey begins with today’s reading' };
}

/** "10 days in a row" / "First day of a new streak" for the completed hero. */
export function streakLine(s: Pick<StreakInfo, 'current'>): string {
  if (s.current <= 0) return '';
  if (s.current === 1) return 'Day one of a new streak';
  return `${s.current} days in a row`;
}

// ───────────────────────────── the week strip ─────────────────────────────

export type DotState = 'read' | 'missed' | 'open' | 'idle';

export interface WeekDot {
  day: DayKey;
  /** read: something was read · missed: nothing was · open: today, not read yet · idle: before the journey began */
  state: DotState;
  isToday: boolean;
  /** Narrow weekday letter: "S" */
  letter: string;
  /** Full weekday for assistive tech: "Saturday" */
  weekday: string;
}

/** The last `n` days ending today, oldest first. Days before `since` are idle rather than missed. */
export function weekDots(active: { has: (day: DayKey) => boolean }, today: DayKey, since?: DayKey, n = 7): WeekDot[] {
  const out: WeekDot[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const day = addDays(today, -i);
    const date = parseDayKey(day);
    const isToday = i === 0;
    let state: DotState;
    if (active.has(day)) state = 'read';
    else if (isToday) state = 'open';
    else if (since && day < since) state = 'idle';
    else state = 'missed';
    out.push({
      day,
      state,
      isToday,
      letter: date.toLocaleDateString(undefined, { weekday: 'narrow' }),
      weekday: date.toLocaleDateString(undefined, { weekday: 'long' }),
    });
  }
  return out;
}

/** The day the journey began: the earlier of the install date and the first logged reading. */
export function journeyStart(sinceIso: string | undefined, firstLogDay?: DayKey): DayKey | undefined {
  let since: DayKey | undefined;
  if (sinceIso) {
    const d = new Date(sinceIso);
    if (!Number.isNaN(d.getTime())) since = dayKey(d);
  }
  if (firstLogDay && (!since || firstLogDay < since)) return firstLogDay;
  return since;
}

// ───────────────────────────── lately ─────────────────────────────

export interface DailyLike {
  key: ChapterKey;
  completedAt?: string;
}

export interface RecentReading {
  day: DayKey;
  key: ChapterKey;
  book: Book;
  chapter: number;
}

/** The most recent completed daily readings before `today`, newest first. Unknown chapters are skipped. */
export function recentReadings(days: Record<DayKey, DailyLike>, today: DayKey, limit = 3): RecentReading[] {
  const out: RecentReading[] = [];
  const keys = Object.keys(days)
    .filter((d) => d < today && days[d]?.completedAt)
    .sort()
    .reverse();
  for (const day of keys) {
    const ref = parseChapterKey(days[day].key);
    if (!ref) continue;
    out.push({ day, key: days[day].key, book: ref.book, chapter: ref.chapter });
    if (out.length >= limit) break;
  }
  return out;
}

// ───────────────────────────── reflections ─────────────────────────────

export interface EntryLike {
  id: string;
  day: DayKey;
  createdAt: string;
  daily: boolean;
  ref?: { bookId: BookId; chapter: number };
}

/**
 * The journal entry written on `day` about a chapter. Entries written as part of the daily
 * reading win; among equals the most recent one does.
 */
export function findReflection<T extends EntryLike>(entries: readonly T[], day: DayKey, bookId: BookId, chapter: number): T | undefined {
  let best: T | undefined;
  for (const e of entries) {
    if (e.day !== day || !e.ref || e.ref.bookId !== bookId || e.ref.chapter !== chapter) continue;
    if (!best || (e.daily && !best.daily) || (e.daily === best.daily && e.createdAt > best.createdAt)) best = e;
  }
  return best;
}

// ───────────────────────────── treasury ─────────────────────────────

export interface SavedLike {
  id: string;
  startOrd: number;
  endOrd: number;
}

const EPOCH: DayKey = '2024-01-01';

/**
 * One saved verse per day. The collection is shuffled once (by the install seed) and walked a
 * step a day, so every verse comes round before any repeats and today's pick never changes.
 */
export function pickTreasure<T extends SavedLike>(verses: readonly T[], day: DayKey, seed: number | string = 0): T | undefined {
  if (!verses.length) return undefined;
  const order = [...verses].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const rand = seededRandom('treasury', seed);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const step = diffDays(EPOCH, day);
  return order[((step % order.length) + order.length) % order.length];
}

// ───────────────────────────── the once-a-day reveal ─────────────────────────────

const REVEAL_KEY = 'selah:today:revealed';
/** Fallback for when storage is unavailable (private mode): remember for as long as the app is open. */
let revealedInMemory: DayKey | undefined;

/** Has today's draw already been unveiled on this device? */
export function revealSeen(day: DayKey, storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): boolean {
  if (revealedInMemory === day) return true;
  try {
    return storage?.getItem(REVEAL_KEY) === day;
  } catch {
    return false;
  }
}

export function markRevealSeen(day: DayKey, storage: Pick<Storage, 'setItem'> | undefined = safeStorage()): void {
  revealedInMemory = day;
  try {
    storage?.setItem(REVEAL_KEY, day);
  } catch {
    /* private mode: remembered in memory only */
  }
}

/** Test hook: forget the in-memory flag. */
export function resetRevealMemory(): void {
  revealedInMemory = undefined;
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
