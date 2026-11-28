/**
 * Verse selection inside one chapter. A selection is an inclusive range of verse numbers.
 *
 *   tap a verse                → select it
 *   tap a different verse      → extend to a range (order does not matter)
 *   tap the selected verse     → clear
 *   tap inside a range         → clear
 *   tap outside a range        → start again from that verse
 */
export interface VerseRange {
  /** First verse (1-based, inclusive) */
  start: number;
  /** Last verse (inclusive, >= start) */
  end: number;
}

export type Selection = VerseRange | null;

export function isSingle(range: VerseRange): boolean {
  return range.start === range.end;
}

export function rangeSize(range: VerseRange): number {
  return range.end - range.start + 1;
}

export function inRange(range: Selection, verse: number): boolean {
  return range !== null && verse >= range.start && verse <= range.end;
}

/** The selection after tapping `verse`. Pure: returns a new object or null, never mutates. */
export function tapVerse(current: Selection, verse: number): Selection {
  if (!Number.isInteger(verse) || verse < 1) return current;
  if (current === null) return { start: verse, end: verse };
  if (inRange(current, verse)) return null;
  if (isSingle(current)) return { start: Math.min(current.start, verse), end: Math.max(current.start, verse) };
  return { start: verse, end: verse };
}

/**
 * Normalise a range coming from the URL (?v=16&ev=18) against a chapter of `max` verses.
 * Returns null when the start verse does not exist; a reversed or overlong end is clamped.
 */
export function clampRange(verse: number | undefined, endVerse: number | undefined, max: number): Selection {
  if (verse === undefined || !Number.isInteger(verse) || verse < 1 || verse > max) return null;
  const end = endVerse !== undefined && Number.isInteger(endVerse) && endVerse > verse ? Math.min(endVerse, max) : verse;
  return { start: verse, end };
}

/** The verse a keyboard user lands on when moving by `delta` through the verses that exist. */
export function stepVerse(numbers: readonly number[], current: number, delta: number): number {
  if (!numbers.length) return current;
  const i = numbers.indexOf(current);
  if (i < 0) return numbers[0];
  return numbers[Math.max(0, Math.min(numbers.length - 1, i + delta))];
}
