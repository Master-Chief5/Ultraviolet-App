import type { Highlight } from '@/search';

export interface Segment {
  text: string;
  mark: boolean;
}

/**
 * Split `text` into plain / marked segments from [start, end) ranges. Ranges may arrive unsorted,
 * overlapping or out of bounds; they are clamped and merged. Never loses or duplicates characters.
 */
export function segmentText(text: string, ranges: readonly Highlight[] | undefined): Segment[] {
  if (!text) return [];
  const clean = (ranges ?? [])
    .map(([a, b]) => [Math.max(0, Math.min(text.length, a | 0)), Math.max(0, Math.min(text.length, b | 0))] as const)
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  const merged: Array<[number, number]> = [];
  for (const [a, b] of clean) {
    const last = merged[merged.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  const out: Segment[] = [];
  let pos = 0;
  for (const [a, b] of merged) {
    if (a > pos) out.push({ text: text.slice(pos, a), mark: false });
    out.push({ text: text.slice(a, b), mark: true });
    pos = b;
  }
  if (pos < text.length) out.push({ text: text.slice(pos), mark: false });
  return out;
}
