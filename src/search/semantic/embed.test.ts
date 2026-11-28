import { afterEach, describe, expect, it, vi } from 'vitest';
import { BOOKS, TOTAL_VERSES, formatOrd, mustBook, verseOrd } from '../../lib/canon';
import { SemanticModel, dotRows, topK } from './embed';
import { SEMANTIC_BYTES } from './index';
import {
  loadPackModel,
  readJson,
  readPack,
  readPackFile,
  toArrayBuffer,
} from './__fixtures__/load-pack';

interface EmbeddingFixture {
  dims: number;
  queries: string[];
  /** base64 float32 [n × dims]: unit(sum of the shipped int8 token rows), computed in Python */
  int8: string;
  /** base64 float32 [n × dims]: unit(mean of the float32 token rows before quantisation) */
  float32: string;
}

const model = loadPackModel();
const fixture = readJson<EmbeddingFixture>(
  new URL('./__fixtures__/embedding-parity.json', import.meta.url),
);
const bsb = readJson<{ books: string[][][] }>(
  new URL('../../../public/data/bible/bsb.json', import.meta.url),
);

function decodeFloats(b64: string): Float32Array {
  return new Float32Array(toArrayBuffer(Buffer.from(b64, 'base64')));
}

function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    ab += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return ab / Math.sqrt(aa * bb);
}

function ord(bookId: string, chapter: number, verse: number): number {
  const o = verseOrd(mustBook(bookId).index, chapter, verse);
  if (o < 0) throw new Error(`No such verse: ${bookId} ${chapter}:${verse}`);
  return o;
}

function must(text: string): Float32Array {
  const v = model.embed(text);
  if (!v) throw new Error(`No embedding for "${text}"`);
  return v;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[s.length >> 1];
}

describe('semantic pack', () => {
  it('has the documented shape', () => {
    const { meta, vocab, tokens, verses } = readPack();
    expect(meta.version).toBe(1);
    expect(meta.license).toBe('MIT');
    expect(meta.model).toMatch(/potion/);
    expect(meta.projection).toBeNull();
    expect(meta.verseCount).toBe(TOTAL_VERSES);
    expect(vocab).toHaveLength(meta.vocabSize);
    expect(new Set(vocab).size).toBe(vocab.length);
    expect(vocab[1]).toBe(meta.unkToken);
    expect(tokens.byteLength).toBe(meta.vocabSize * meta.dims);
    expect(verses.byteLength).toBe(meta.verseCount * meta.dims);
    expect(meta.tokenScale).toBeGreaterThan(0);
    expect(meta.verseScale).toBeGreaterThan(0);
    expect(model.dims).toBe(meta.dims);
    expect(model.verseCount).toBe(TOTAL_VERSES);
  });

  it('stays within the size budget and SEMANTIC_BYTES describes it', () => {
    const { meta, tokens, verses } = readPack();
    expect(tokens.byteLength + verses.byteLength).toBeLessThanOrEqual(9_000_000);
    const total =
      tokens.byteLength +
      verses.byteLength +
      readPackFile(meta.files.vocab).byteLength +
      readPackFile('meta.json').byteLength;
    expect(Math.abs(SEMANTIC_BYTES - total) / total).toBeLessThan(0.02);
    expect(meta.bytes).toEqual({
      vocab: readPackFile(meta.files.vocab).byteLength,
      tokens: tokens.byteLength,
      verses: verses.byteLength,
    });
  });

  it('stores verse vectors as int8 unit vectors', () => {
    const { meta, verses } = readPack();
    const v = new Int8Array(verses);
    for (let o = 0; o < meta.verseCount; o += 389) {
      let ss = 0;
      for (let j = 0; j < meta.dims; j++) ss += (v[o * meta.dims + j] * meta.verseScale) ** 2;
      expect(Math.sqrt(ss)).toBeGreaterThan(0.98);
      expect(Math.sqrt(ss)).toBeLessThan(1.02);
    }
  });

  it('rejects inconsistent buffers', () => {
    const { meta, vocab, tokens, verses } = readPack();
    expect(() => SemanticModel.fromBuffers(meta, vocab, tokens.slice(1), verses)).toThrow(
      /token matrix/,
    );
    expect(() => SemanticModel.fromBuffers(meta, vocab, tokens, verses.slice(0, 1000))).toThrow(
      /verse matrix/,
    );
    expect(() => SemanticModel.fromBuffers(meta, vocab.slice(1), tokens, verses)).toThrow(
      /vocabulary/,
    );
    expect(() => SemanticModel.fromBuffers({ ...meta, version: 2 }, vocab, tokens, verses)).toThrow(
      /version/,
    );
    expect(() =>
      SemanticModel.fromBuffers({ ...meta, projection: { type: 'pca' } }, vocab, tokens, verses),
    ).toThrow(/projection/);
  });
});

describe('embedding parity with the Python reference', () => {
  const int8 = decodeFloats(fixture.int8);
  const float32 = decodeFloats(fixture.float32);

  it('has about fifty fixture queries for the shipped dimensions', () => {
    expect(fixture.dims).toBe(model.dims);
    expect(fixture.queries.length).toBeGreaterThanOrEqual(50);
    expect(int8.length).toBe(fixture.queries.length * fixture.dims);
    expect(float32.length).toBe(fixture.queries.length * fixture.dims);
  });

  it('matches embeddings computed from the same int8 matrix (cosine > 0.9999)', () => {
    fixture.queries.forEach((q, i) => {
      const ref = int8.subarray(i * model.dims, (i + 1) * model.dims);
      expect(cosine(must(q), ref), q).toBeGreaterThan(0.9999);
    });
  });

  it('stays close to the float32 model (cosine > 0.98)', () => {
    const cosines = fixture.queries.map((q, i) =>
      cosine(must(q), float32.subarray(i * model.dims, (i + 1) * model.dims)),
    );
    cosines.forEach((c, i) => expect(c, fixture.queries[i]).toBeGreaterThan(0.98));
    expect(cosines.reduce((a, b) => a + b, 0) / cosines.length).toBeGreaterThan(0.999);
  });
});

describe('SemanticModel.embed', () => {
  it('returns unit vectors', () => {
    const v = must('The LORD is my shepherd; I shall not want.');
    expect(v).toHaveLength(model.dims);
    expect(cosine(v, v)).toBeCloseTo(1, 6);
    expect(Math.hypot(...v)).toBeCloseTo(1, 5);
  });

  it('returns null when nothing is known', () => {
    expect(model.embed('')).toBeNull();
    expect(model.embed('   \n')).toBeNull();
    expect(model.embed('🙏🙏')).toBeNull();
    expect(model.embed('[UNK]')).toBeNull();
  });

  it('ignores case, accents, spacing and unknown words', () => {
    const a = must('grace and peace');
    expect(cosine(a, must('  GRACE   and\tPeace '))).toBeCloseTo(1, 6);
    expect(cosine(a, must('gráce 🙏 and peace'))).toBeCloseTo(1, 6);
  });

  it('puts related texts closer than unrelated ones', () => {
    const worry = must('I am anxious and worried');
    expect(cosine(worry, must('fear and anxiety'))).toBeGreaterThan(
      cosine(worry, must('the genealogy of the kings')) + 0.2,
    );
  });

  it('embedMany lays rows out in order and leaves empty rows zero', () => {
    const texts = ['grace', '', 'forgive one another', '🙏'];
    const rows = model.embedMany(texts);
    expect(rows).toHaveLength(texts.length * model.dims);
    const row = (i: number): Float32Array => rows.subarray(i * model.dims, (i + 1) * model.dims);
    expect(cosine(row(0), must('grace'))).toBeCloseTo(1, 6);
    expect(cosine(row(2), must('forgive one another'))).toBeCloseTo(1, 6);
    expect(row(1).every((x) => x === 0)).toBe(true);
    expect(row(3).every((x) => x === 0)).toBe(true);
    expect(model.embedMany([])).toHaveLength(0);
  });

  it('ranks short topic names against a query with dotRows + topK', () => {
    const topics = ['anxiety', 'genealogies', 'forgiveness', 'money', 'marriage', 'grief'];
    const rows = model.embedMany(topics);
    const best = (q: string): string =>
      topics[topK(dotRows(rows, model.dims, must(q)), 1)[0].index];
    expect(best('worried and afraid about the future')).toBe('anxiety');
    expect(best('forgive someone who hurt me')).toBe('forgiveness');
    expect(best('my husband and I keep arguing')).toBe('marriage');
    expect(best('I lost my mother last week')).toBe('grief');
  });
});

describe('verse vectors line up with the Bible text', () => {
  it('has a vector for every verse with text and none for the empty ones', () => {
    let empty = 0;
    BOOKS.forEach((book, b) => {
      bsb.books[b].forEach((chapter, c) => {
        chapter.forEach((text, v) => {
          const o = verseOrd(b, c + 1, v + 1);
          const has = model.verseVector(o) !== null;
          if (!text) empty++;
          if (has !== (text !== ''))
            throw new Error(`Vector/text mismatch at ${book.id} ${c + 1}:${v + 1}`);
        });
      });
    });
    expect(empty).toBeGreaterThan(0);
    expect(model.verseVector(-1)).toBeNull();
    expect(model.verseVector(TOTAL_VERSES)).toBeNull();
    expect(model.verseVector(1.5)).toBeNull();
  });

  it('embeds a verse text onto its own stored vector', () => {
    let checked = 0;
    BOOKS.forEach((_, b) => {
      bsb.books[b].forEach((chapter, c) => {
        chapter.forEach((text, v) => {
          const o = verseOrd(b, c + 1, v + 1);
          if (o % 211 !== 0 || !text) return;
          const stored = model.verseVector(o);
          expect(stored).not.toBeNull();
          expect(cosine(must(text), stored as Float32Array), formatOrd(o)).toBeGreaterThan(0.99);
          checked++;
        });
      });
    });
    expect(checked).toBeGreaterThan(140);
  });
});

describe('SemanticModel.scoreVerses / topVerses', () => {
  it('scores are cosines against the stored verse vectors', () => {
    const q = must('love your enemies');
    const scores = model.scoreVerses(q);
    expect(scores).toHaveLength(TOTAL_VERSES);
    for (const o of [0, 1, 4999, 23145, ord('JHN', 3, 16), TOTAL_VERSES - 1]) {
      expect(scores[o]).toBeCloseTo(cosine(q, model.verseVector(o) as Float32Array), 5);
    }
    let max = -Infinity;
    let min = Infinity;
    for (const s of scores) {
      max = Math.max(max, s);
      min = Math.min(min, s);
    }
    expect(max).toBeLessThanOrEqual(1.0001);
    expect(min).toBeGreaterThanOrEqual(-1.0001);
  });

  it('writes into a caller-supplied buffer and ignores the scale of the query', () => {
    const q = must('the fruit of the Spirit');
    const out = new Float32Array(TOTAL_VERSES);
    expect(model.scoreVerses(q, out)).toBe(out);
    const scaled = model.scoreVerses(q.map((x) => x * 3));
    for (let o = 0; o < TOTAL_VERSES; o += 997) expect(scaled[o]).toBeCloseTo(out[o], 5);
    expect(() => model.scoreVerses(new Float32Array(model.dims + 1))).toThrow(/dimensions/);
  });

  it('gives empty verses a zero score and never returns them', () => {
    const emptyOrds: number[] = [];
    BOOKS.forEach((_, b) =>
      bsb.books[b].forEach((chapter, c) =>
        chapter.forEach((text, v) => {
          if (!text) emptyOrds.push(verseOrd(b, c + 1, v + 1));
        }),
      ),
    );
    const q = must('prayer and fasting');
    const scores = model.scoreVerses(q);
    for (const o of emptyOrds) expect(scores[o]).toBe(0);
    const everything = model.topVerses(q, TOTAL_VERSES);
    expect(everything).toHaveLength(TOTAL_VERSES - emptyOrds.length);
    const returned = new Set(everything.map((h) => h.ord));
    for (const o of emptyOrds) expect(returned.has(o)).toBe(false);
  });

  it('topVerses equals a full sort of scoreVerses', () => {
    const q = must('do not be afraid');
    const scores = model.scoreVerses(q);
    const order = Array.from(scores.keys())
      .filter((o) => model.verseVector(o) !== null)
      .sort((a, b) => scores[b] - scores[a] || a - b);
    for (const k of [1, 10, 50, 333]) {
      const top = model.topVerses(q, k);
      expect(top.map((h) => h.ord)).toEqual(order.slice(0, k));
      top.forEach((h) => expect(h.score).toBeCloseTo(scores[h.ord], 6));
    }
    expect(model.topVerses(q, 0)).toEqual([]);
  });

  it('applies the accept filter', () => {
    const q = must('the love of God');
    const psalms = mustBook('PSA');
    const inPsalms = (o: number): boolean =>
      o >= psalms.firstVerseOrd && o < psalms.firstVerseOrd + psalms.verseCount;
    const top = model.topVerses(q, 25, inPsalms);
    expect(top).toHaveLength(25);
    expect(top.every((h) => inPsalms(h.ord))).toBe(true);
    const unfiltered = model.topVerses(q, TOTAL_VERSES).filter((h) => inPsalms(h.ord));
    expect(top.map((h) => h.ord)).toEqual(unfiltered.slice(0, 25).map((h) => h.ord));
    expect(model.topVerses(q, 5, () => false)).toEqual([]);
  });
});

describe('search behaviour', () => {
  it('"anxiety and worry" surfaces a classic passage in the top 15', () => {
    const wanted = new Set([ord('1PE', 5, 7), ord('PHP', 4, 6)]);
    for (let v = 25; v <= 34; v++) wanted.add(ord('MAT', 6, v));
    const top = model.topVerses(must('anxiety and worry'), 15);
    expect(top).toHaveLength(15);
    expect(
      top.some((h) => wanted.has(h.ord)),
      top.map((h) => formatOrd(h.ord)).join(', '),
    ).toBe(true);
  });

  it('"forgive someone who hurt me" surfaces a forgiveness verse in the top 10', () => {
    const wanted = new Set([
      ord('COL', 3, 13),
      ord('MAT', 6, 14),
      ord('EPH', 4, 32),
      ord('LUK', 17, 3),
    ]);
    const top = model.topVerses(must('forgive someone who hurt me'), 10);
    expect(
      top.some((h) => wanted.has(h.ord)),
      top.map((h) => formatOrd(h.ord)).join(', '),
    ).toBe(true);
  });

  it('finds the verse a paraphrase points at', () => {
    const top = model.topVerses(must('God loved the world so much that he gave his only son'), 3);
    expect(top.map((h) => h.ord)).toContain(ord('JHN', 3, 16));
  });

  it('similarVerses returns neighbours of John 3:16 without the verse itself', () => {
    const john316 = ord('JHN', 3, 16);
    const near = model.similarVerses(john316, 12);
    expect(near).toHaveLength(12);
    expect(near.some((h) => h.ord === john316)).toBe(false);
    for (let i = 1; i < near.length; i++)
      expect(near[i - 1].score).toBeGreaterThanOrEqual(near[i].score);
    expect(near[0].score).toBeGreaterThan(0.4);
    expect(near[0].score).toBeLessThanOrEqual(1.0001);
    expect(model.similarVerses(-5, 3)).toEqual([]);
    expect(model.similarVerses(TOTAL_VERSES, 3)).toEqual([]);
  });

  it('similarVerses pairs up parallel passages', () => {
    // "Who of you by worrying can add a single hour to his life?" — Matthew 6:27 and Luke 12:25
    const near = model.similarVerses(ord('MAT', 6, 27), 3);
    expect(near[0].ord).toBe(ord('LUK', 12, 25));
    expect(near[0].score).toBeGreaterThan(0.95);
  });
});

describe('topK', () => {
  it('returns the best scores in descending order', () => {
    expect(topK([0.1, 0.9, 0.5, 0.7, -1], 3)).toEqual([
      { index: 1, score: 0.9 },
      { index: 3, score: 0.7 },
      { index: 2, score: 0.5 },
    ]);
    expect(topK([3, 1, 2], 10).map((h) => h.index)).toEqual([0, 2, 1]);
    expect(topK([3, 1, 2], 0)).toEqual([]);
    expect(topK([], 5)).toEqual([]);
  });

  it('breaks ties by the lower index, also at the cut-off', () => {
    expect(topK([1, 1, 1, 1], 2).map((h) => h.index)).toEqual([0, 1]);
    expect(topK([2, 5, 2, 5, 2, 7], 4).map((h) => h.index)).toEqual([5, 1, 3, 0]);
  });

  it('skips NaN and rejected candidates', () => {
    expect(topK([NaN, 0.2, NaN, -Infinity], 5).map((h) => h.index)).toEqual([1]);
    expect(topK([5, 4, 3, 2, 1], 2, (i) => i % 2 === 1).map((h) => h.index)).toEqual([1, 3]);
  });

  it('agrees with a full sort on random data with many ties', () => {
    let seed = 12345;
    const rand = (): number => {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
      return seed;
    };
    for (let round = 0; round < 60; round++) {
      const n = 1 + (rand() % 400);
      const scores = Float32Array.from({ length: n }, () => (rand() % 23) / 7);
      const k = 1 + (rand() % (n + 5));
      const accept = round % 3 === 0 ? (i: number) => i % 3 !== 0 : undefined;
      const expected = Array.from(scores.keys())
        .filter((i) => !accept || accept(i))
        .sort((a, b) => scores[b] - scores[a] || a - b)
        .slice(0, k);
      expect(topK(scores, k, accept).map((h) => h.index)).toEqual(expected);
    }
  });
});

describe('performance smoke test', () => {
  it('embeds a short query in well under half a millisecond', () => {
    const queries = [
      'anxiety and worry',
      'forgive someone who hurt me',
      'how to pray',
      "God's love for me",
    ];
    for (let i = 0; i < 400; i++) model.embed(queries[i % queries.length]);
    const runs = 2000;
    const t = performance.now();
    for (let i = 0; i < runs; i++) model.embed(queries[i % queries.length]);
    expect((performance.now() - t) / runs).toBeLessThan(0.5);
  });

  it('scores and ranks every verse quickly', () => {
    const q = must('comfort for those who mourn');
    const out = new Float32Array(TOTAL_VERSES);
    for (let i = 0; i < 8; i++) model.scoreVerses(q, out);
    const score: number[] = [];
    const rank: number[] = [];
    for (let i = 0; i < 15; i++) {
      let t = performance.now();
      model.scoreVerses(q, out);
      score.push(performance.now() - t);
      t = performance.now();
      model.topVerses(q, 50);
      rank.push(performance.now() - t);
    }
    // targets are 15 ms on this class of machine; the thresholds leave room for a busy CI box
    expect(median(score)).toBeLessThan(60);
    expect(median(rank)).toBeLessThan(80);
  });
});

describe('loadSemantic', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('downloads once, reports progress and can be retried after a failure', async () => {
    vi.resetModules();
    const mod = await import('./index');
    const requested: string[] = [];
    let failing = true;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL): Promise<Response> => {
      const url = String(input);
      requested.push(url);
      expect(url.startsWith('/data/semantic/')).toBe(true);
      const name = url.slice('/data/semantic/'.length);
      if (failing && name === 'tokens.bin') return new Response('unavailable', { status: 503 });
      return new Response(toArrayBuffer(readPackFile(name)));
    });

    await expect(mod.loadSemantic()).rejects.toThrow(/tokens\.bin \(503\)/);
    expect(mod.getLoadedSemantic()).toBeUndefined();

    failing = false;
    requested.length = 0;
    const progress: Array<[number, number]> = [];
    const first = mod.loadSemantic({
      onProgress: (loaded, total) => progress.push([loaded, total]),
    });
    expect(mod.loadSemantic()).toBe(first);
    const loaded = await first;
    expect(await mod.loadSemantic()).toBe(loaded);
    expect(mod.getLoadedSemantic()).toBe(loaded);
    expect([...requested].sort()).toEqual(
      ['meta.json', 'tokens.bin', 'verses.bin', 'vocab.json'].map((f) => `/data/semantic/${f}`),
    );

    const total = progress[progress.length - 1][1];
    expect(progress.length).toBeGreaterThanOrEqual(3);
    expect(progress[progress.length - 1][0]).toBe(total);
    for (let i = 1; i < progress.length; i++)
      expect(progress[i][0]).toBeGreaterThanOrEqual(progress[i - 1][0]);
    expect(Math.abs(total - mod.SEMANTIC_BYTES) / total).toBeLessThan(0.02);

    expect(loaded.dims).toBe(model.dims);
    const q = loaded.embed('anxiety and worry') as Float32Array;
    expect(loaded.topVerses(q, 5)).toEqual(model.topVerses(q, 5));
  });
});
