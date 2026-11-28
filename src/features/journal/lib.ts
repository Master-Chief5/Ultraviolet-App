/**
 * Pure journal logic: references, excerpts, search & filters, grouping, stats, "on this day",
 * and the Markdown / plain-text export. No DOM, no stores — tested in lib.test.ts.
 */
import { formatChapter, formatVerse, getBook, versesInChapter, type BookId } from '@/lib/canon';
import { parseDayKey, type DayKey } from '@/lib/dates';
import {
  MOODS,
  wordCount,
  type EntryKind,
  type JournalEntry,
  type Mood,
  type PassageRef,
} from '@/store/journal';
import { KIND_LABEL } from './prompts';

// ───────────────────────────── references ─────────────────────────────

/** "John 3", "John 3:16–18"; undefined when the book is unknown. */
export function refLabel(
  ref: PassageRef | undefined,
  opts: { short?: boolean } = {},
): string | undefined {
  if (!ref || !getBook(ref.bookId)) return undefined;
  return ref.verse
    ? formatVerse(ref.bookId, ref.chapter, ref.verse, ref.endVerse, opts)
    : formatChapter(ref.bookId, ref.chapter, opts);
}

/**
 * The passage named by composer URL params: undefined when none was given, 'invalid' when the
 * book, chapter or verse does not exist. A reversed or out-of-range end verse is dropped.
 */
export function passageFromParams(o: {
  bookId?: BookId;
  chapter?: number;
  verse?: number;
  endVerse?: number;
}): PassageRef | undefined | 'invalid' {
  if (!o.bookId && !o.chapter) return undefined;
  const book = o.bookId ? getBook(o.bookId.toUpperCase()) : undefined;
  if (!book || !o.chapter || o.chapter > book.chapterCount) return 'invalid';
  const max = versesInChapter(book.id, o.chapter);
  if (o.verse && o.verse > max) return 'invalid';
  const ref: PassageRef = { bookId: book.id, chapter: o.chapter };
  if (o.verse) {
    ref.verse = o.verse;
    if (o.endVerse && o.endVerse > o.verse) ref.endVerse = Math.min(o.endVerse, max);
  }
  return ref;
}

export function moodInfo(mood: Mood | undefined) {
  return mood ? MOODS.find((m) => m.id === mood) : undefined;
}

// ───────────────────────────── text ─────────────────────────────

/** Whitespace-collapsed text cut at a word boundary with an ellipsis. */
export function excerpt(text: string, max = 200): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max + 1);
  const space = cut.lastIndexOf(' ');
  const base = (space > max * 0.6 ? cut.slice(0, space) : flat.slice(0, max)).replace(
    /[\s,;:.–—-]+$/,
    '',
  );
  return `${base}…`;
}

/** The first line (or sentence) of a body, for an entry without a title. */
export function firstLine(body: string, max = 64): string {
  const line = body.trim().split(/\n/)[0] ?? '';
  const sentence = /^(.+?[.!?])(\s|$)/.exec(line)?.[1] ?? line;
  return excerpt(sentence, max);
}

/** What a card shows: a heading and the excerpt beneath it (without repeating the heading). */
export function cardText(
  e: Pick<JournalEntry, 'title' | 'body'>,
  max = 200,
): { heading: string; excerpt: string } {
  if (e.title.trim()) return { heading: e.title.trim(), excerpt: excerpt(e.body, max) };
  const heading = firstLine(e.body);
  const flat = e.body.replace(/\s+/g, ' ').trim();
  const bare = heading.replace(/…$/, '');
  const rest =
    !heading.endsWith('…') && flat.startsWith(bare) ? flat.slice(bare.length).trim() : flat;
  return { heading, excerpt: excerpt(rest, max) };
}

/** Body split into paragraphs (blank-line separated), each with its single line breaks kept. */
export function paragraphs(body: string): string[][] {
  return body
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n+/)
    .map((p) => p.split('\n').map((l) => l.trimEnd()))
    .filter((p) => p.some((l) => l.trim()));
}

// ───────────────────────────── search & filters ─────────────────────────────

export interface JournalFilters {
  q: string;
  kind?: EntryKind;
  mood?: Mood;
  tag?: string;
  /** Only entries spoken (voice or mixed) */
  voice?: boolean;
}

export function hasFilters(f: JournalFilters): boolean {
  return !!(f.q.trim() || f.kind || f.mood || f.tag || f.voice);
}

function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Everything searchable about an entry, folded once. */
export function haystack(e: JournalEntry): string {
  const ref = refLabel(e.ref);
  const book = e.ref ? getBook(e.ref.bookId) : undefined;
  return fold(
    [
      e.title,
      e.body,
      e.tags.map((t) => `#${t}`).join(' '),
      ref ?? '',
      book?.abbr ?? '',
      e.prompt ?? '',
      KIND_LABEL[e.kind] ?? '',
    ].join('\n'),
  );
}

/** Folded search words; quoted phrases stay together. */
export function queryTerms(q: string): string[] {
  const out: string[] = [];
  const re = /"([^"]+)"|(\S+)/g;
  let m: RegExpExecArray | null;
  const folded = fold(q);
  while ((m = re.exec(folded))) {
    const t = (m[1] ?? m[2] ?? '').trim();
    if (t) out.push(t);
  }
  return out;
}

/**
 * Entries matching every filter and every search word (in title, body, tags, passage, prompt).
 * Pass a haystack cache to keep typing smooth with hundreds of entries.
 */
export function filterEntries(
  entries: readonly JournalEntry[],
  f: JournalFilters,
  hay: (e: JournalEntry) => string = haystack,
): JournalEntry[] {
  const terms = queryTerms(f.q);
  const tag = f.tag?.toLowerCase();
  return entries.filter((e) => {
    if (f.kind && e.kind !== f.kind) return false;
    if (f.mood && e.mood !== f.mood) return false;
    if (tag && !e.tags.includes(tag)) return false;
    if (f.voice && e.via === 'typed') return false;
    if (!terms.length) return true;
    const h = hay(e);
    return terms.every((t) => h.includes(t));
  });
}

/** Newest first. */
export function sortEntries(entries: readonly JournalEntry[]): JournalEntry[] {
  return [...entries].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Tags by how often they are used, most used first. */
export function tagCounts(entries: readonly JournalEntry[]): Array<{ tag: string; count: number }> {
  const map = new Map<string, number>();
  for (const e of entries) for (const t of e.tags) map.set(t, (map.get(t) ?? 0) + 1);
  return [...map.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/** Tag suggestions for the composer: used tags starting with (then containing) the typed text. */
export function suggestTags(
  all: ReadonlyArray<{ tag: string }>,
  typed: string,
  taken: readonly string[],
  limit = 6,
): string[] {
  const q = normalizeTag(typed);
  const free = all.map((t) => t.tag).filter((t) => !taken.includes(t));
  if (!q) return free.slice(0, limit);
  const starts = free.filter((t) => t.startsWith(q) && t !== q);
  const contains = free.filter((t) => !t.startsWith(q) && t.includes(q));
  return [...starts, ...contains].slice(0, limit);
}

/** "#Hope " → "hope" */
export function normalizeTag(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, '')
    .replace(/\s+/g, '-')
    .replace(/[,]+/g, '')
    .toLowerCase()
    .slice(0, 32);
}

// ───────────────────────────── grouping & stats ─────────────────────────────

export interface MonthGroup {
  /** "2026-11" */
  key: string;
  label: string;
  entries: JournalEntry[];
}

/** Split newest-first entries into month groups (input order is kept). */
export function groupByMonth(entries: readonly JournalEntry[], locale?: string): MonthGroup[] {
  const groups: MonthGroup[] = [];
  for (const e of entries) {
    const key = e.day.slice(0, 7);
    let g = groups[groups.length - 1];
    if (!g || g.key !== key) {
      const d = parseDayKey(`${key}-01`);
      g = {
        key,
        label: d.toLocaleDateString(locale, { month: 'long', year: 'numeric' }),
        entries: [],
      };
      groups.push(g);
    }
    g.entries.push(e);
  }
  return groups;
}

export interface JournalStats {
  entries: number;
  words: number;
  days: number;
}

export function journalStats(entries: readonly JournalEntry[]): JournalStats {
  const days = new Set<DayKey>();
  let words = 0;
  for (const e of entries) {
    days.add(e.day);
    words += wordCount(e.body) + wordCount(e.title);
  }
  return { entries: entries.length, words, days: days.size };
}

/**
 * Entries written on this calendar day (same day of the month) in an earlier month or year,
 * newest first. Same-date-in-earlier-years come before same-day-in-earlier-months.
 */
export function onThisDay(
  entries: readonly JournalEntry[],
  today: DayKey,
  limit = 3,
): JournalEntry[] {
  const dom = today.slice(8, 10);
  const md = today.slice(5, 10);
  const earlier = entries.filter((e) => e.day < today && e.day.slice(8, 10) === dom);
  const rank = (e: JournalEntry) => (e.day.slice(5, 10) === md ? 0 : 1);
  return [...earlier]
    .sort((a, b) => rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}

/** "A year ago", "3 months ago", "2 years ago" — for "on this day". */
export function agoLabel(day: DayKey, today: DayKey): string {
  const a = parseDayKey(day);
  const b = parseDayKey(today);
  const months = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  if (months % 12 === 0 && months >= 12)
    return months === 12 ? 'A year ago today' : `${months / 12} years ago today`;
  if (months === 1) return 'A month ago today';
  return `${months} months ago today`;
}

/** Older (earlier) and newer neighbours of an entry in time. */
export function neighbours(
  entries: readonly JournalEntry[],
  id: string,
): { older?: JournalEntry; newer?: JournalEntry } {
  const sorted = sortEntries(entries);
  const i = sorted.findIndex((e) => e.id === id);
  if (i < 0) return {};
  return { newer: sorted[i - 1], older: sorted[i + 1] };
}

// ───────────────────────────── export ─────────────────────────────

export interface ExportOptions {
  /** Formats an entry's timestamp (defaults to the device locale) */
  formatDate?: (iso: string) => string;
  /** When the export was made */
  now?: Date;
}

const defaultDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

function entryMeta(e: JournalEntry, fmt: (iso: string) => string): string[] {
  const parts = [fmt(e.createdAt)];
  const ref = refLabel(e.ref);
  if (ref) parts.push(ref);
  parts.push(KIND_LABEL[e.kind] ?? 'Reflection');
  const mood = moodInfo(e.mood);
  if (mood) parts.push(mood.label);
  return parts;
}

function heading(e: JournalEntry): string {
  return e.title.trim() || firstLine(e.body) || KIND_LABEL[e.kind] || 'Entry';
}

/** The journal as Markdown, newest first. */
export function journalToMarkdown(entries: readonly JournalEntry[], o: ExportOptions = {}): string {
  const fmt = o.formatDate ?? defaultDate;
  const sorted = sortEntries(entries);
  const out: string[] = [
    '# Selah journal',
    '',
    `_${sorted.length} ${sorted.length === 1 ? 'entry' : 'entries'} · exported ${fmt((o.now ?? new Date()).toISOString())}_`,
  ];
  for (const e of sorted) {
    out.push(
      '',
      '---',
      '',
      `## ${heading(e).replace(/\n/g, ' ')}`,
      '',
      `*${entryMeta(e, fmt).join(' · ')}*`,
      '',
    );
    if (e.prompt) out.push(`> ${e.prompt}`, '');
    out.push(e.body.trim());
    if (e.tags.length) out.push('', `Tags: ${e.tags.map((t) => `#${t}`).join(' ')}`);
  }
  return `${out.join('\n')}\n`;
}

/** The journal as plain text, newest first. */
export function journalToText(entries: readonly JournalEntry[], o: ExportOptions = {}): string {
  const fmt = o.formatDate ?? defaultDate;
  const sorted = sortEntries(entries);
  const out: string[] = [
    'SELAH JOURNAL',
    `${sorted.length} ${sorted.length === 1 ? 'entry' : 'entries'}, exported ${fmt((o.now ?? new Date()).toISOString())}`,
  ];
  for (const e of sorted) {
    out.push('', '* * *', '', heading(e), entryMeta(e, fmt).join(' · '), '');
    if (e.prompt) out.push(`(${e.prompt})`, '');
    out.push(e.body.trim());
    if (e.tags.length) out.push('', `Tags: ${e.tags.join(', ')}`);
  }
  return `${out.join('\n')}\n`;
}

/** One entry as shareable text. */
export function entryToText(e: JournalEntry, fmt: (iso: string) => string = defaultDate): string {
  const lines = [heading(e), entryMeta(e, fmt).join(' · '), '', e.body.trim()];
  if (e.tags.length) lines.push('', e.tags.map((t) => `#${t}`).join(' '));
  return lines.join('\n');
}
