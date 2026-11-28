import { beforeAll, describe, expect, it } from 'vitest';
import { parseReference } from '../lib/refs';
import { createEngine, type SearchEngine } from './engine';
import type { SearchHit, SearchRequest } from './types';
import { hasTranslation, readSemantic, readTopics, readTranslation, readXrefs } from './__fixtures__/data';

let bsb: SearchEngine;
let lexOnly: SearchEngine;

beforeAll(() => {
  const data = readTranslation('bsb');
  lexOnly = createEngine({ translation: data });
  bsb = createEngine({ translation: data, index: lexOnly.index });
  bsb.attach({ topics: readTopics(), xrefs: readXrefs(), semantic: readSemantic() });
});

function ords(ref: string): [number, number] {
  const r = parseReference(ref);
  if (!r) throw new Error(`bad ref ${ref}`);
  return [r.startOrd, r.endOrd];
}
function covers(h: SearchHit, ref: string): boolean {
  const [s, e] = ords(ref);
  return h.startOrd <= s && h.endOrd >= e;
}
function rank(hits: SearchHit[], ref: string): number {
  return hits.findIndex((h) => covers(h, ref));
}
function top(engine: SearchEngine, req: SearchRequest, n = 10): SearchHit[] {
  return engine.search({ limit: n, ...req }).hits;
}
function anyIn(hits: SearchHit[], refs: string[]): boolean {
  return refs.some((r) => rank(hits, r) >= 0);
}

describe('lexical modes', () => {
  it('builds the index fast enough', () => {
    expect(lexOnly.stats().buildMs).toBeLessThan(1500);
    expect(lexOnly.stats().verseCount).toBeGreaterThan(31000);
  });

  it('phrase "love your enemies" → Matthew 5:44 and Luke 6:27 on top', () => {
    const res = bsb.search({ query: 'love your enemies', mode: 'phrase' });
    const first2 = res.hits.slice(0, 2);
    expect(anyIn(first2, ['Matthew 5:44'])).toBe(true);
    expect(anyIn(first2, ['Luke 6:27'])).toBe(true);
    expect(res.hits[0].highlights.length).toBeGreaterThan(0);
    const [a, b] = res.hits[0].highlights[0];
    expect(res.hits[0].text.slice(a, b).toLowerCase()).toBe('love your enemies');
  });

  it("mode 'all' faith hope love → 1 Corinthians 13:13 in top 3", () => {
    const res = bsb.search({ query: 'faith hope love', mode: 'all' });
    expect(rank(res.hits.slice(0, 3), '1 Cor 13:13')).toBeGreaterThanOrEqual(0);
    for (const h of res.hits) expect(h.highlights.length).toBeGreaterThanOrEqual(3);
  });

  it('any ⊇ all, exclusion, OR and wildcard work', () => {
    const all = bsb.search({ query: 'faith hope', mode: 'all' }).total;
    const any = bsb.search({ query: 'faith hope', mode: 'any' }).total;
    expect(any).toBeGreaterThan(all);
    const excl = bsb.search({ query: 'love -god', mode: 'all', limit: 200 });
    expect(excl.total).toBeGreaterThan(0);
    for (const h of excl.hits) expect(h.text.toLowerCase()).not.toMatch(/\bgod\b/);
    const or = bsb.search({ query: 'locust OR locusts', mode: 'all', limit: 200 });
    const just = bsb.search({ query: 'locust', mode: 'all' }).total;
    expect(or.total).toBe(just);
    const or2 = bsb.search({ query: 'gazelle OR antelope', mode: 'all', limit: 200 });
    expect(or2.total).toBeGreaterThan(bsb.search({ query: 'gazelle', mode: 'all' }).total);
    for (const h of or2.hits) expect(h.text.toLowerCase()).toMatch(/gazelle|antelope/);
    const wild = bsb.search({ query: 'redeem*', mode: 'all', limit: 200 });
    expect(wild.total).toBeGreaterThan(50);
    for (const h of wild.hits) expect(h.text.toLowerCase()).toMatch(/\bredeem/);
  });

  it('scopes, filters and the histogram agree with totals; canonical sort is monotonic', () => {
    const res = bsb.search({ query: 'shepherd in:psalms', limit: 5 });
    expect(rank(res.hits.slice(0, 3), 'Psalm 23:1')).toBeGreaterThanOrEqual(0);
    for (const h of res.hits) expect(h.bookIndex).toBe(18);
    for (const mode of ['all', 'smart'] as const) {
      const r = bsb.search({ query: 'light', mode, filters: { testament: 'NT' }, sort: 'canonical', limit: 200 });
      expect(r.histogram.reduce((a, b) => a + b, 0)).toBe(r.total);
      expect(r.histogram.slice(0, 39).every((n) => n === 0)).toBe(true);
      for (let i = 1; i < r.hits.length; i++) expect(r.hits[i].startOrd).toBeGreaterThanOrEqual(r.hits[i - 1].startOrd);
      const page2 = bsb.search({ query: 'light', mode, filters: { testament: 'NT' }, sort: 'canonical', limit: 10, offset: 10 });
      expect(page2.hits.map((h) => h.key)).toEqual(r.hits.slice(10, 20).map((h) => h.key));
    }
    const g = bsb.search({ query: 'kingdom', mode: 'all', filters: { groups: ['gospels'], books: [42, 43] } });
    expect(g.total).toBe(g.histogram[42]);
  });

  it('phrase mode handles stop-word-only queries', () => {
    const res = lexOnly.search({ query: 'to be or not to be', mode: 'phrase' });
    expect(res.kind).toBe('search');
    const smart = lexOnly.search({ query: 'I am who I am' });
    expect(rank(smart.hits.slice(0, 3), 'Exodus 3:14')).toBeGreaterThanOrEqual(0);
  });

  it('is robust to odd input', () => {
    for (const query of ['', '   ', '!!!', '"', 'OR', '-', 'a', '*', '(.*)[^$]', 'x'.repeat(2000), '😀 שָׁלוֹם', 'in:psalms']) {
      for (const mode of ['smart', 'all', 'any', 'phrase'] as const) {
        const r = bsb.search({ query, mode });
        expect(r.histogram).toHaveLength(66);
        expect(['search', 'empty', 'reference']).toContain(r.kind);
      }
    }
    expect(bsb.search({ query: '  ' }).kind).toBe('empty');
  });
});

describe('references', () => {
  it('answers a reference with its verses, and can be forced to search', () => {
    const res = bsb.search({ query: 'jn 3:16' });
    expect(res.kind).toBe('reference');
    expect(res.hits).toHaveLength(1);
    expect(res.hits[0].ref).toBe('John 3:16');
    expect(res.hits[0].text).toMatch(/so loved the world/);
    const ps = bsb.search({ query: 'Psalm 119' });
    expect(ps.kind).toBe('reference');
    expect(ps.total).toBe(176);
    const long = bsb.search({ query: 'Genesis 1-10' });
    expect(long.reference!.truncated).toBe(true);
    expect(long.total).toBe(200);
    expect(long.notices.length).toBe(1);
    const forced = bsb.search({ query: 'jn 3:16', forceSearch: true });
    expect(forced.kind).toBe('search');
    const book = bsb.search({ query: 'job' });
    expect(book.kind).toBe('search');
    expect(book.reference?.label).toBe('Job');
  });
});

describe('smart (hybrid) search', () => {
  const cases: Array<[string, string[]]> = [
    ['anxiety', ['Philippians 4:6', '1 Peter 5:7']],
    ['feeling lonely', ['Psalm 25:16', 'Deuteronomy 31:6', 'Psalm 68:6', 'Psalm 27:10', 'Genesis 2:18', 'Hebrews 13:5', 'Matthew 28:20']],
    ['loneliness', ['Psalm 25:16', 'Deuteronomy 31:6', 'Psalm 68:6', 'Psalm 27:10', 'Genesis 2:18', 'Hebrews 13:5']],
    ['fear of the future', ['Jeremiah 29:11', 'Matthew 6:34', 'Isaiah 41:10', '2 Timothy 1:7', 'Philippians 4:6', '1 John 4:18', 'Proverbs 27:1']],
    ['how to forgive someone who hurt me', ['Matthew 6:14', 'Colossians 3:13', 'Ephesians 4:32', 'Mark 11:25', 'Luke 17:3', 'Matthew 18:21']],
    ['what happens after we die', ['Hebrews 9:27', '2 Corinthians 5:8', 'Ecclesiastes 12:7', 'John 11:25', 'Ecclesiastes 9:5', '1 Thessalonians 4:13', 'Philippians 1:21', 'Luke 23:43']],
    ['raising children', ['Proverbs 22:6', 'Ephesians 6:4', 'Colossians 3:21', 'Deuteronomy 6:7', 'Proverbs 29:15', 'Proverbs 13:24']],
    ['money and greed', ['1 Timothy 6:10', 'Hebrews 13:5', 'Ecclesiastes 5:10', 'Luke 12:15', 'Matthew 6:24']],
    ['purpose of my life', ['Jeremiah 29:11', 'Romans 8:28', 'Ephesians 2:10', 'Ecclesiastes 12:13', 'Proverbs 19:21', 'Psalm 138:8']],
  ];
  for (const [query, refs] of cases) {
    it(`"${query}" → well-known verses in the top 10`, () => {
      const hits = top(bsb, { query });
      expect(anyIn(hits, refs), hits.map((h) => h.ref).join(', ')).toBe(true);
    });
  }

  it('"anxiety" has both Philippians 4:6 and 1 Peter 5:7 in the top 10, with explanations', () => {
    const res = bsb.search({ query: 'anxiety' });
    expect(rank(res.hits, 'Philippians 4:6')).toBeGreaterThanOrEqual(0);
    expect(rank(res.hits, '1 Peter 5:7')).toBeGreaterThanOrEqual(0);
    expect(res.topics[0]).toMatchObject({ name: 'anxiety', title: 'Anxiety' });
    expect(res.topics[0].confidence).toBe(1);
    const h = res.hits[rank(res.hits, '1 Peter 5:7')];
    expect(h.sources).toContain('topic');
    expect(h.topics).toContain('anxiety');
    for (const hit of res.hits) {
      expect(hit.score).toBeGreaterThan(0);
      expect(hit.score).toBeLessThanOrEqual(1);
    }
    expect(res.parsed.expansions.anxiety).toBeDefined();
  });

  it('suggests corrections for typos and still finds results', () => {
    const res = bsb.search({ query: 'forgivness' });
    expect(res.didYouMean).toBe('forgiveness');
    expect(res.hits.length).toBeGreaterThan(0);
    expect(res.hits.slice(0, 5).some((h) => /forgiv/i.test(h.text))).toBe(true);
    expect(lexOnly.search({ query: 'shepard', mode: 'all' }).didYouMean).toBe('shepherd');
  });

  it('returns meaning/topic results when no word matches', () => {
    const res = bsb.search({ query: 'burnout' });
    expect(res.hits.length).toBeGreaterThan(0);
  });

  it('works without optional layers (lexical only)', () => {
    const res = lexOnly.search({ query: 'anxiety' });
    expect(res.layers).toEqual({ words: true, topics: false, meaning: false });
    expect(res.hits.length).toBeGreaterThan(0);
    expect(res.hits.every((h) => h.sources.join() === 'words')).toBe(true);
  });

  it('answers typical queries quickly', () => {
    const t0 = performance.now();
    for (const q of ['love', 'peace that passes understanding', 'anxiety', 'the lord is my shepherd']) bsb.search({ query: q });
    expect((performance.now() - t0) / 4).toBeLessThan(40);
  });
});

describe('related, suggest, topics', () => {
  it('related(John 3:16) includes cross references and meaning neighbours', () => {
    const [ord] = ords('John 3:16');
    const rel = bsb.related(ord);
    const xr = rel.filter((r) => r.source === 'xref');
    expect(xr.length).toBeGreaterThan(3);
    expect(xr.some((r) => covers({ startOrd: r.startOrd, endOrd: r.endOrd } as SearchHit, 'Romans 5:8') || covers({ startOrd: r.startOrd, endOrd: r.endOrd } as SearchHit, '1 John 4:9'))).toBe(true);
    expect(rel.some((r) => r.source === 'meaning')).toBe(true);
    expect(new Set(rel.map((r) => r.key)).size).toBe(rel.length);
    expect(rel.every((r) => r.startOrd !== ord || r.endOrd !== ord)).toBe(true);
    expect(bsb.related(-1)).toEqual([]);
  });

  it('suggest mixes topics, books and words', () => {
    expect(bsb.suggest('anx').some((s) => s.kind === 'topic' && s.value === 'anxiety')).toBe(true);
    expect(bsb.suggest('joh').some((s) => s.kind === 'book' && s.label === 'John')).toBe(true);
    expect(bsb.suggest('john 3:1')[0]).toMatchObject({ kind: 'reference', label: 'John 3:1' });
    expect(bsb.suggest('the righteo').some((s) => s.kind === 'word' && s.value === 'the righteous')).toBe(true);
    expect(bsb.suggest('')).toEqual([]);
  });

  it('getTopic and featuredTopics', () => {
    const t = bsb.getTopic('Anxiety')!;
    expect(t.name).toBe('anxiety');
    expect(t.passages.length).toBe(t.size);
    expect(t.passages[0].text.length).toBeGreaterThan(0);
    expect(bsb.getTopic(t.id)!.name).toBe('anxiety');
    expect(bsb.getTopic('no such topic at all xyz')).toBeUndefined();
    const f = bsb.featuredTopics(12);
    expect(f).toHaveLength(12);
    expect(f[0].title).toBe('Anxiety');
    expect(bsb.stats().topicCount).toBeGreaterThan(6000);
  });
});

describe.skipIf(!hasTranslation('kjv'))('KJV', () => {
  let kjv: SearchEngine;
  beforeAll(() => {
    kjv = createEngine({ translation: readTranslation('kjv') });
    kjv.attach({ topics: readTopics(), semantic: readSemantic() });
  });

  it('"charity" finds 1 Corinthians 13', () => {
    const hits = top(kjv, { query: 'charity', mode: 'all' }, 10);
    expect(hits.filter((h) => h.ref.startsWith('1 Corinthians 13')).length).toBeGreaterThanOrEqual(2);
    expect(rank(top(kjv, { query: 'charity' }, 10), '1 Corinthians 13:4')).toBeGreaterThanOrEqual(0);
  });

  it('"thou shalt not" phrase works and archaic forms are stemmed', () => {
    const res = kjv.search({ query: 'thou shalt not', mode: 'phrase', limit: 200 });
    expect(res.total).toBeGreaterThan(100);
    expect(anyIn(res.hits, ['Exodus 20:13'])).toBe(true);
    const loveth = kjv.search({ query: 'love', mode: 'all', limit: 200 });
    expect(loveth.hits.some((h) => /\bloveth\b/i.test(h.text))).toBe(true);
    expect(rank(top(kjv, { query: 'anxiety' }), 'Philippians 4:6')).toBeGreaterThanOrEqual(0);
  });

  it('does not "correct" a real English word the translation lacks before topic matching', () => {
    // "anxious" never occurs in the KJV; it must not be rewritten to "envious" (regression)
    const res = kjv.search({ query: 'anxious for nothing', limit: 20 });
    expect(res.corrections.map((c) => c.from)).not.toContain('anxious');
    expect(res.didYouMean).toBeUndefined();
    const names = res.topics.map((t) => t.name.toLowerCase());
    expect(names.some((n) => /envi|tithe/.test(n))).toBe(false);
    expect(anyIn(res.hits, ['Philippians 4:6', '1 Peter 5:7', 'Matthew 6:25'])).toBe(true);
    // genuine misspellings are still corrected
    expect(kjv.search({ query: 'forgivness' }).didYouMean).toBe('forgiveness');
  });

  it('keeps real words intact before the meaning model has loaded', () => {
    const early = createEngine({ translation: readTranslation('kjv') });
    early.attach({ topics: readTopics() });
    const res = early.search({ query: 'anxious for nothing', limit: 20 });
    expect(res.corrections).toEqual([]);
    expect(res.topics.map((t) => t.name.toLowerCase()).some((n) => /envi|tith/.test(n))).toBe(false);
    expect(early.search({ query: 'forgivness' }).didYouMean).toBe('forgiveness');
  });
});
