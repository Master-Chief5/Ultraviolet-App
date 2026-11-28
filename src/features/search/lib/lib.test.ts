import { describe, expect, it } from 'vitest';
import { EMPTY_STATE, clearFilters, filtersOf, hasFilters, parseSearchState, resultKey, toSearchParams } from './url';
import { segmentText } from './highlight';
import { RECENT_KEY, loadRecent, pushRecent, removeRecent, saveRecent } from './recent';
import { barHeights, booksWithHits, groupHistogram } from './histogram';
import { describeStatus, formatBytes } from './status';
import type { EngineStatus } from '@/search/types';

const sp = (s: string) => new URLSearchParams(s);

describe('url codec', () => {
  it('parses an empty query string to defaults', () => {
    expect(parseSearchState(sp(''))).toEqual(EMPTY_STATE);
  });

  it('parses every field and drops junk', () => {
    const s = parseSearchState(sp('q=love&mode=phrase&t=NT&g=gospels,nope,paul,gospels&b=rom,JHN,XXX&sort=canonical&topic=anxiety&words=1'));
    expect(s).toEqual({
      q: 'love',
      mode: 'phrase',
      testament: 'NT',
      groups: ['gospels', 'paul'],
      books: [42, 44],
      sort: 'canonical',
      topic: 'anxiety',
      force: true,
    });
    expect(parseSearchState(sp('mode=weird&sort=x&t=mid')).mode).toBe('smart');
    expect(parseSearchState(sp('mode=weird&sort=x&t=mid')).sort).toBe('relevance');
    expect(parseSearchState(sp('t=mid')).testament).toBeUndefined();
  });

  it('round-trips and omits defaults', () => {
    expect(toSearchParams(EMPTY_STATE).toString()).toBe('');
    const s = parseSearchState(sp('q=a b&mode=any&t=ot&g=law&b=GEN&sort=canonical&topic=x&words=1'));
    expect(parseSearchState(toSearchParams(s))).toEqual(s);
    expect(toSearchParams({ ...EMPTY_STATE, q: 'hope in:psalms' }).toString()).toBe('q=hope+in%3Apsalms');
  });

  it('builds filters', () => {
    expect(filtersOf(EMPTY_STATE)).toBeUndefined();
    expect(hasFilters(EMPTY_STATE)).toBe(false);
    const s = { ...EMPTY_STATE, testament: 'OT' as const, books: [18] };
    expect(filtersOf(s)).toEqual({ testament: 'OT', books: [18] });
    expect(hasFilters(clearFilters(s))).toBe(false);
  });

  it('result key ignores topic but tracks translation', () => {
    const a = { ...EMPTY_STATE, q: 'hope' };
    expect(resultKey(a, 'bsb')).toBe(resultKey({ ...a, topic: 'x' }, 'bsb'));
    expect(resultKey(a, 'bsb')).not.toBe(resultKey(a, 'kjv'));
  });
});

describe('segmentText', () => {
  it('splits into marked and plain parts', () => {
    expect(segmentText('Be anxious for nothing', [[3, 10]])).toEqual([
      { text: 'Be ', mark: false },
      { text: 'anxious', mark: true },
      { text: ' for nothing', mark: false },
    ]);
  });
  it('merges overlaps, clamps and sorts without losing text', () => {
    const text = 'abcdefghij';
    const segs = segmentText(text, [[8, 50], [2, 4], [3, 6], [-5, 1], [5, 5]]);
    expect(segs.map((s) => s.text).join('')).toBe(text);
    expect(segs.filter((s) => s.mark).map((s) => s.text)).toEqual(['a', 'cdef', 'ij']);
  });
  it('handles no ranges and empty text', () => {
    expect(segmentText('abc', undefined)).toEqual([{ text: 'abc', mark: false }]);
    expect(segmentText('', [[0, 2]])).toEqual([]);
  });
});

describe('recent searches', () => {
  it('pushes newest first, dedupes, caps', () => {
    let l: string[] = [];
    for (let i = 0; i < 15; i++) l = pushRecent(l, `q${i}`);
    expect(l).toHaveLength(12);
    expect(l[0]).toBe('q14');
    l = pushRecent(l, '  Q3 ');
    expect(l[0]).toBe('Q3');
    expect(l.filter((x) => x.toLowerCase() === 'q3')).toHaveLength(1);
    expect(pushRecent(l, '   ')).toEqual(l);
    expect(removeRecent(l, 'q3')).not.toContain('Q3');
  });
  it('loads and saves through a storage, tolerating junk', () => {
    const map = new Map<string, string>();
    const store = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
    expect(loadRecent(store)).toEqual([]);
    saveRecent(['a', 'b'], store);
    expect(loadRecent(store)).toEqual(['a', 'b']);
    map.set(RECENT_KEY, '{bad json');
    expect(loadRecent(store)).toEqual([]);
    map.set(RECENT_KEY, JSON.stringify(['ok', 3, null, '']));
    expect(loadRecent(store)).toEqual(['ok']);
    const throwing = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
    expect(loadRecent(throwing)).toEqual([]);
    expect(() => saveRecent(['a'], throwing)).not.toThrow();
  });
});

describe('histogram', () => {
  it('groups 66 books into sections', () => {
    const hist = Array.from({ length: 66 }, () => 0);
    hist[0] = 3; // Genesis
    hist[18] = 10; // Psalms
    hist[42] = 5; // John
    const g = groupHistogram(hist);
    expect(g.reduce((a, b) => a + b.count, 0)).toBe(18);
    expect(g.reduce((a, b) => a + b.books.length, 0)).toBe(66);
    expect(g.find((x) => x.id === 'law')?.count).toBe(3);
    expect(g.find((x) => x.id === 'wisdom')?.count).toBe(10);
    expect(g.find((x) => x.id === 'gospels')?.count).toBe(5);
    expect(booksWithHits(hist)).toBe(3);
  });
  it('scales bars with a visible floor', () => {
    expect(barHeights([0, 0])).toEqual([0, 0]);
    const h = barHeights([100, 25, 1, 0]);
    expect(h[0]).toBe(1);
    expect(h[1]).toBeCloseTo(0.5);
    expect(h[2]).toBeCloseTo(0.1);
    expect(h[3]).toBe(0);
    expect(barHeights([1000, 1])[1]).toBe(0.08);
  });
});

describe('status line', () => {
  const base: EngineStatus = { lexical: 'idle', topics: 'idle', semantic: 'idle', xrefs: 'idle', translations: [], semanticEnabled: true };
  it('describes progress', () => {
    expect(describeStatus(base, 'bsb').text).toBe('Preparing search…');
    const ready = { ...base, lexical: 'ready' as const, translations: ['bsb' as const] };
    expect(describeStatus(ready, 'kjv').busy).toBe(true);
    expect(describeStatus({ ...ready, topics: 'ready', semantic: 'loading', progress: 0.42 }, 'bsb').text).toBe('Loading meaning search… 42%');
    expect(describeStatus({ ...ready, topics: 'ready', semantic: 'ready' }, 'bsb').text).toBe('Meaning search ready');
    expect(describeStatus({ ...ready, topics: 'ready', semanticEnabled: false }, 'bsb').text).toBe('Word search ready');
    expect(describeStatus({ ...base, lexical: 'error' }, 'bsb').tone).toBe('error');
  });
  it('formats bytes', () => {
    expect(formatBytes(9_253_000)).toBe('9.3 MB');
    expect(formatBytes(1200)).toBe('1 KB');
  });
});
