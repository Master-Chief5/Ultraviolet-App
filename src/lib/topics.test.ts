import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { TOTAL_VERSES } from './canon';
import { parseReference } from './refs';
import { loadTopics, normalizeTopicName, parseTopics, type TopicsIndex } from './topics';

const raw: unknown = JSON.parse(readFileSync(new URL('../../public/data/topics.json', import.meta.url), 'utf8'));
const topics: TopicsIndex = parseTopics(raw);

function covers(topic: string, ref: string): boolean {
  const i = topics.find(topic);
  const r = parseReference(ref);
  if (i < 0 || !r) return false;
  return topics.passages(i).some((p) => p.startOrd <= r.startOrd && p.endOrd >= r.endOrd);
}

describe('topics.json', () => {
  it('has the expected shape and metadata', () => {
    expect(topics.count).toBeGreaterThan(6000);
    expect(topics.names).toHaveLength(topics.count);
    expect(topics.meta).toEqual({
      source: 'OpenBible.info Topical Bible',
      license: 'CC-BY',
      url: 'https://www.openbible.info/topics/',
    });
  });

  it('keeps every invariant', () => {
    const sorted = [...topics.names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    expect(topics.names).toEqual(sorted);
    const rawRefs = (raw as { refs: number[][] }).refs;
    for (let i = 0; i < topics.count; i++) {
      const name = topics.names[i];
      expect(name.length).toBeGreaterThan(0);
      expect(name).toBe(name.trim());
      // names are unique after normalisation, so find() round-trips
      expect(topics.find(name)).toBe(i);
      const ps = topics.passages(i);
      expect(ps.length).toBe(topics.size(i));
      expect(ps.length).toBe(rawRefs[i].length / 3); // nothing silently filtered
      expect(ps.length).toBeGreaterThanOrEqual(2);
      for (let j = 0; j < ps.length; j++) {
        const p = ps[j];
        expect(p.startOrd).toBeGreaterThanOrEqual(0);
        expect(p.endOrd).toBeGreaterThanOrEqual(p.startOrd);
        expect(p.endOrd).toBeLessThan(TOTAL_VERSES);
        expect(p.endOrd - p.startOrd).toBeLessThan(40);
        expect(p.score).toBeGreaterThan(0);
        if (j > 0) {
          const q = ps[j - 1];
          expect(q.score > p.score || (q.score === p.score && q.startOrd <= p.startOrd)).toBe(true);
        }
      }
    }
  });

  it('contains the everyday topics', () => {
    for (const t of ['anxiety', 'forgiveness', 'love', 'faith', 'hope', 'fear', 'loneliness', 'marriage', 'money']) {
      const i = topics.find(t);
      expect(i, t).toBeGreaterThanOrEqual(0);
      expect(topics.size(i), t).toBeGreaterThanOrEqual(5);
    }
    expect(topics.find('Anxiety ')).toBe(topics.find('anxiety'));
    expect(topics.find('no such topic at all')).toBe(-1);
  });

  it('maps passages to the right verses', () => {
    expect(covers('anxiety', 'Philippians 4:6')).toBe(true);
    expect(covers('anxiety', '1 Peter 5:7')).toBe(true);
    expect(covers('love', '1 Corinthians 13:4')).toBe(true);
    expect(covers('faith', 'Hebrews 11:1')).toBe(true);
    expect(covers('forgiveness', '1 John 1:9')).toBe(true);
    expect(covers('10 commandments', 'Exodus 20:1')).toBe(true);
  });

  it('normalises names like the build script', () => {
    expect(normalizeTopicName('  Self-Control ')).toBe('self control');
    expect(normalizeTopicName('end_times')).toBe('end times');
    expect(normalizeTopicName('"Grace!"')).toBe('grace');
    expect(normalizeTopicName('a   b\tc')).toBe('a b c');
  });

  it('rejects malformed data', () => {
    expect(() => parseTopics(null)).toThrow();
    expect(() => parseTopics({ version: 2, names: [], refs: [] })).toThrow();
    expect(() => parseTopics({ version: 1, names: ['a'], refs: [] })).toThrow();
    expect(() => parseTopics({ version: 1, names: ['a'], refs: [[1, 2]] })).toThrow();
    const ok = parseTopics({ version: 1, names: ['x'], refs: [[5, 7, 3, 1, 1, 2]] });
    expect(ok.passages(0)).toEqual([
      { startOrd: 5, endOrd: 7, score: 3 },
      { startOrd: 1, endOrd: 1, score: 2 },
    ]);
    expect(ok.passages(9)).toEqual([]);
    expect(ok.size(9)).toBe(0);
  });
});

describe('loadTopics', () => {
  it('fetches data/topics.json, memoises, and retries after a failure', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(raw), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      await expect(loadTopics()).rejects.toThrow(/404/);
      const a = await loadTopics();
      expect(await loadTopics()).toBe(a);
      expect(a.count).toBe(topics.count);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/data\/topics\.json$/);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
