/**
 * Rank fusion for hybrid search: weighted reciprocal-rank fusion with an agreement bonus, plus
 * merging of overlapping verse ranges. Pure functions.
 */
import type { HitSource } from './types';

/** A ranked candidate list from one source. Items are best first. */
export interface RankedList {
  source: HitSource;
  /** relative trust in this source for this query (0 disables it) */
  weight: number;
  items: Array<{ startOrd: number; endOrd: number; topics?: string[] }>;
}

export interface FusedCandidate {
  startOrd: number;
  endOrd: number;
  /** fused score (unnormalised) */
  score: number;
  /** best rank (0-based) per contributing source */
  ranks: Partial<Record<HitSource, number>>;
  topics: string[];
}

export interface FuseOptions {
  /** RRF damping constant (smaller = top ranks matter more). Default 30. */
  k?: number;
  /** extra multiplier per additional agreeing source. Default 0.3. */
  agreement?: number;
  /** longest range a merge may produce (verses). Default 20. */
  maxMergedSpan?: number;
}

/**
 * Fuse ranked lists. Single verses that fall inside a range candidate (e.g. a topic passage) count
 * for that range; overlapping ranges are merged when the union stays short.
 */
export function fuse(lists: RankedList[], opts: FuseOptions = {}): FusedCandidate[] {
  const k = opts.k ?? 30;
  const agreement = opts.agreement ?? 0.3;
  const maxSpan = opts.maxMergedSpan ?? 20;
  const active = lists.filter((l) => l.weight > 0 && l.items.length);

  // 1. collect range candidates (multi-verse items) and an ord → range lookup
  const cands = new Map<string, FusedCandidate>();
  const cover = new Map<number, FusedCandidate>();
  const get = (s: number, e: number) => {
    const key = `${s}-${e}`;
    let c = cands.get(key);
    if (!c) cands.set(key, (c = { startOrd: s, endOrd: e, score: 0, ranks: {}, topics: [] }));
    return c;
  };
  for (const l of active) {
    for (const it of l.items) {
      if (it.endOrd > it.startOrd) {
        const c = get(it.startOrd, it.endOrd);
        for (let o = it.startOrd; o <= it.endOrd; o++) {
          const prev = cover.get(o);
          // prefer the shortest covering range (most specific)
          if (!prev || prev.endOrd - prev.startOrd > c.endOrd - c.startOrd) cover.set(o, c);
        }
      }
    }
  }
  // 2. assign best rank per source
  for (const l of active) {
    l.items.forEach((it, rank) => {
      const c = it.endOrd > it.startOrd ? get(it.startOrd, it.endOrd) : (cover.get(it.startOrd) ?? get(it.startOrd, it.startOrd));
      const prev = c.ranks[l.source];
      if (prev === undefined || rank < prev) c.ranks[l.source] = rank;
      if (it.topics) for (const t of it.topics) if (!c.topics.includes(t)) c.topics.push(t);
    });
  }
  // 3. score
  const weight = new Map(active.map((l) => [l.source, l.weight] as const));
  for (const c of cands.values()) {
    let s = 0;
    let n = 0;
    for (const src of Object.keys(c.ranks) as HitSource[]) {
      s += (weight.get(src) ?? 0) / (k + 1 + c.ranks[src]!);
      n++;
    }
    c.score = s * (1 + agreement * Math.max(0, n - 1));
  }
  const sorted = [...cands.values()].filter((c) => c.score > 0);
  sorted.sort((a, b) => b.score - a.score || a.startOrd - b.startOrd);
  return mergeOverlaps(sorted, maxSpan);
}

/**
 * Greedy merge, best first: a candidate contained in a kept one is absorbed (its sources and
 * topics are added, plus half its score); an overlapping one extends the kept range when the union
 * stays within `maxSpan` verses; otherwise it is kept separately.
 */
export function mergeOverlaps(sorted: FusedCandidate[], maxSpan: number): FusedCandidate[] {
  const kept: FusedCandidate[] = [];
  for (const c of sorted) {
    let merged = false;
    for (const h of kept) {
      if (c.startOrd > h.endOrd || c.endOrd < h.startOrd) continue;
      const s = Math.min(h.startOrd, c.startOrd);
      const e = Math.max(h.endOrd, c.endOrd);
      const contained = c.startOrd >= h.startOrd && c.endOrd <= h.endOrd;
      if (!contained && e - s + 1 > maxSpan) continue;
      h.startOrd = s;
      h.endOrd = e;
      h.score += c.score * 0.5;
      for (const src of Object.keys(c.ranks) as HitSource[]) {
        const r = c.ranks[src]!;
        if (h.ranks[src] === undefined || r < h.ranks[src]!) h.ranks[src] = r;
      }
      for (const t of c.topics) if (!h.topics.includes(t)) h.topics.push(t);
      merged = true;
      break;
    }
    if (!merged) kept.push({ ...c, ranks: { ...c.ranks }, topics: [...c.topics] });
  }
  kept.sort((a, b) => b.score - a.score || a.startOrd - b.startOrd);
  return kept;
}

/** The score a candidate ranked first by every active source would get (for 0..1 display scores). */
export function idealScore(lists: RankedList[], opts: FuseOptions = {}): number {
  const k = opts.k ?? 30;
  const agreement = opts.agreement ?? 0.3;
  const active = lists.filter((l) => l.weight > 0 && l.items.length);
  const s = active.reduce((a, l) => a + l.weight / (k + 1), 0);
  return s * (1 + agreement * Math.max(0, active.length - 1));
}
