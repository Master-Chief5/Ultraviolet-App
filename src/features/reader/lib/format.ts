/** Text that leaves the reader: what gets copied and shared, plus small display formatters. */
import { formatVerse, type BookId } from '@/lib/canon';
import type { VerseRange } from './selection';

export interface VerseLike {
  n: number;
  text: string;
}

/** The text of the verses inside a range, joined with single spaces (omitted verses are skipped). */
export function rangeText(verses: readonly VerseLike[], range: VerseRange): string {
  return verses
    .filter((v) => v.n >= range.start && v.n <= range.end && v.text.trim())
    .map((v) => v.text.trim())
    .join(' ');
}

/** "John 3:16" or "John 3:16–18". */
export function rangeReference(bookId: BookId, chapter: number, range: VerseRange): string {
  return formatVerse(bookId, chapter, range.start, range.end > range.start ? range.end : undefined);
}

/**
 * What lands on the clipboard:
 *
 *   For God so loved the world…
 *   — John 3:16 (BSB)
 */
export function formatCopy(text: string, reference: string, abbr?: string): string {
  const body = text.replace(/\s+/g, ' ').trim();
  const cite = abbr ? `${reference} (${abbr.toUpperCase()})` : reference;
  return body ? `${body}\n— ${cite}` : cite;
}

/** "1 verse" / "36 verses" */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "5 min read" */
export function readingTimeLabel(minutes: number): string {
  return `${Math.max(1, Math.round(minutes))} min read`;
}

/**
 * A percentage that can be counted up smoothly: always one decimal below 10%
 * ("3.4%"), whole numbers above ("42%"), and never "0%" for a non-zero fraction.
 */
export function percentTick(fraction: number): string {
  const pct = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0)) * 100;
  if (pct === 0) return '0%';
  if (pct < 0.1) return '0.1%';
  if (pct >= 100) return '100%';
  if (pct < 10) return `${pct.toFixed(1)}%`;
  return `${Math.min(99, Math.round(pct))}%`;
}

/** Cut long text at a word boundary and add an ellipsis. */
export function clip(text: string, max: number): string {
  const t = text.trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:—–-]+$/, '')}…`;
}
