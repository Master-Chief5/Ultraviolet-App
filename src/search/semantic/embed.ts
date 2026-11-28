/**
 * "Search by meaning" without an ML runtime.
 *
 * The pack in /data/semantic/ is a static embedding model (model2vec potion-base-8M, MIT): one
 * int8 vector per WordPiece token, plus one int8 unit vector per Bible verse (global verse
 * ordinal order, see src/lib/canon.ts). A text embedding is the L2-normalised sum of its token
 * vectors, and relevance is the cosine between a query embedding and a verse vector.
 *
 * Pure TypeScript over typed arrays: runs in the main thread, in a web worker and in node.
 */
import { WordPieceTokenizer } from './tokenizer';

/** Shape of /data/semantic/meta.json (written by scripts/build-semantic.py). */
export interface SemanticMeta {
  version: number;
  /** Hugging Face model id, e.g. "minishlab/potion-base-8M" */
  model: string;
  revision?: string;
  license: string;
  url: string;
  /** Embedding dimensions */
  dims: number;
  vocabSize: number;
  verseCount: number;
  /** float token value = int8 * tokenScale */
  tokenScale: number;
  /** float verse value = int8 * verseScale */
  verseScale: number;
  lowercase: boolean;
  stripAccents: boolean;
  cleanText?: boolean;
  handleChineseChars?: boolean;
  unkToken: string;
  continuingPrefix: string;
  maxInputCharsPerWord: number;
  specialTokens?: string[];
  files: { vocab: string; tokens: string; verses: string };
  /** Byte size of every file, for download progress */
  bytes?: { vocab: number; tokens: number; verses: number };
  /** Runtime projection; always null — dimension reduction and whitening are baked into the matrices. */
  projection: null | Record<string, unknown>;
  /** How the matrices were derived from the published model (informational). */
  transform?: Record<string, unknown>;
}

export interface VerseHit {
  /** Global verse ordinal 0..31101 */
  ord: number;
  /** Cosine similarity, -1..1 */
  score: number;
}

export interface RowHit {
  index: number;
  score: number;
}

/**
 * The k highest scores in descending order (ties: lower index first) without sorting the whole
 * array. `accept` is only consulted for candidates that would make the cut. NaN and -Infinity
 * scores are never returned.
 */
export function topK(
  scores: ArrayLike<number>,
  k: number,
  accept?: (index: number) => boolean,
): RowHit[] {
  const n = scores.length;
  const cap = Math.min(Math.max(0, Math.floor(k)), n);
  if (cap === 0) return [];
  // binary heap with the worst kept hit at the root (lowest score; on ties the higher index)
  const hs = new Float64Array(cap);
  const hi = new Int32Array(cap);
  let size = 0;
  for (let i = 0; i < n; i++) {
    const s = scores[i];
    if (size === cap) {
      if (!(s > hs[0])) continue;
      if (accept && !accept(i)) continue;
      // replace the root and sift down
      let p = 0;
      for (;;) {
        let c = 2 * p + 1;
        if (c >= cap) break;
        if (c + 1 < cap && (hs[c + 1] < hs[c] || (hs[c + 1] === hs[c] && hi[c + 1] > hi[c]))) c++;
        if (hs[c] < s || (hs[c] === s && hi[c] > i)) {
          hs[p] = hs[c];
          hi[p] = hi[c];
          p = c;
        } else break;
      }
      hs[p] = s;
      hi[p] = i;
    } else {
      if (!(s > -Infinity)) continue;
      if (accept && !accept(i)) continue;
      // append and sift up; on equal scores the newcomer (higher index) is the worse one and rises
      let c = size++;
      while (c > 0) {
        const p = (c - 1) >> 1;
        if (hs[p] >= s) {
          hs[c] = hs[p];
          hi[c] = hi[p];
          c = p;
        } else break;
      }
      hs[c] = s;
      hi[c] = i;
    }
  }
  const out: RowHit[] = new Array(size);
  for (let j = 0; j < size; j++) out[j] = { index: hi[j], score: hs[j] };
  out.sort((a, b) => b.score - a.score || a.index - b.index);
  return out;
}

/**
 * Dot product of `query` with every row of a row-major [n × dims] matrix (for example the result
 * of `embedMany`; with unit rows and a unit query this is the cosine).
 */
export function dotRows(
  rows: Float32Array,
  dims: number,
  query: Float32Array,
  out?: Float32Array,
): Float32Array {
  const n = dims > 0 ? Math.floor(rows.length / dims) : 0;
  const res = out && out.length >= n ? out : new Float32Array(n);
  for (let i = 0, o = 0; i < n; i++, o += dims) {
    let s = 0;
    for (let j = 0; j < dims; j++) s += query[j] * rows[o + j];
    res[i] = s;
  }
  return res;
}

export class SemanticModel {
  /** Embedding dimensions */
  readonly dims: number;
  /** Number of verse vectors (31,102) */
  readonly verseCount: number;
  readonly meta: SemanticMeta;
  readonly tokenizer: WordPieceTokenizer;

  private readonly tokens: Int8Array;
  private readonly verses: Int8Array;
  /** 1 / |int8 verse row|; 0 for the verses the translation leaves empty */
  private readonly invNorm: Float32Array;
  private readonly sum: Int32Array;
  private readonly scratch: Float32Array;

  private constructor(meta: SemanticMeta, vocab: string[], tokens: Int8Array, verses: Int8Array) {
    this.meta = meta;
    this.dims = meta.dims;
    this.verseCount = meta.verseCount;
    this.tokens = tokens;
    this.verses = verses;
    this.tokenizer = new WordPieceTokenizer(vocab, {
      lowercase: meta.lowercase,
      stripAccents: meta.stripAccents,
      cleanText: meta.cleanText,
      handleChineseChars: meta.handleChineseChars,
      unkToken: meta.unkToken,
      continuingPrefix: meta.continuingPrefix,
      maxInputCharsPerWord: meta.maxInputCharsPerWord,
      specialTokens: meta.specialTokens,
    });
    this.sum = new Int32Array(this.dims);
    this.scratch = new Float32Array(this.verseCount);
    const d = this.dims;
    const inv = new Float32Array(this.verseCount);
    for (let i = 0, o = 0; i < this.verseCount; i++, o += d) {
      let s = 0;
      for (let j = 0; j < d; j++) s += verses[o + j] * verses[o + j];
      inv[i] = s > 0 ? 1 / Math.sqrt(s) : 0;
    }
    this.invNorm = inv;
  }

  /** Build a model from the four files of the pack (the buffers are used in place, not copied). */
  static fromBuffers(
    meta: SemanticMeta,
    vocab: string[],
    tokens: ArrayBuffer,
    verses: ArrayBuffer,
  ): SemanticModel {
    if (meta.version !== 1) throw new Error(`Unsupported semantic pack version: ${meta.version}`);
    if (meta.projection != null)
      throw new Error('Semantic packs with a runtime projection are not supported');
    if (!(meta.dims > 0)) throw new Error('Semantic pack has no dimensions');
    if (vocab.length !== meta.vocabSize) {
      throw new Error(`Semantic vocabulary has ${vocab.length} tokens, expected ${meta.vocabSize}`);
    }
    if (tokens.byteLength !== meta.vocabSize * meta.dims) {
      throw new Error(
        `Semantic token matrix is ${tokens.byteLength} bytes, expected ${meta.vocabSize * meta.dims}`,
      );
    }
    if (verses.byteLength !== meta.verseCount * meta.dims) {
      throw new Error(
        `Semantic verse matrix is ${verses.byteLength} bytes, expected ${meta.verseCount * meta.dims}`,
      );
    }
    return new SemanticModel(meta, vocab, new Int8Array(tokens), new Int8Array(verses));
  }

  /**
   * Whether a (lower-case) word is a whole word of the model's English vocabulary — i.e. a real
   * word, not a misspelling, even when a given Bible translation never uses it.
   */
  knowsWord(word: string): boolean {
    return word.length > 0 && !word.startsWith('##') && this.tokenizer.has(word);
  }

  /** Unit embedding of a text, or null when it contains no known token. */
  embed(text: string): Float32Array | null {
    const out = new Float32Array(this.dims);
    return this.embedInto(text, out, 0) ? out : null;
  }

  /** Row-major [texts.length × dims] unit embeddings; rows of texts without known tokens stay zero. */
  embedMany(texts: string[]): Float32Array {
    const d = this.dims;
    const out = new Float32Array(texts.length * d);
    for (let i = 0; i < texts.length; i++) this.embedInto(texts[i], out, i * d);
    return out;
  }

  /**
   * Cosine similarity of `query` with every verse (index = global verse ordinal). Empty verses
   * score 0. Pass `out` (length ≥ verseCount) to avoid an allocation.
   */
  scoreVerses(query: Float32Array, out?: Float32Array): Float32Array {
    const d = this.dims;
    const n = this.verseCount;
    if (query.length !== d) throw new Error(`Query has ${query.length} dimensions, expected ${d}`);
    const res = out && out.length >= n ? out : new Float32Array(n);
    const v = this.verses;
    const inv = this.invNorm;
    let qq = 0;
    for (let j = 0; j < d; j++) qq += query[j] * query[j];
    const qn = qq > 0 ? 1 / Math.sqrt(qq) : 0;
    for (let i = 0, o = 0; i < n; i++, o += d) {
      let s = 0;
      for (let j = 0; j < d; j++) s += query[j] * v[o + j];
      res[i] = s * inv[i] * qn;
    }
    return res;
  }

  /**
   * The k verses closest to `query`, best first. `accept` filters candidates (for example to one
   * book or testament); verses without text are never returned.
   */
  topVerses(query: Float32Array, k: number, accept?: (ord: number) => boolean): VerseHit[] {
    const scores = this.scoreVerses(query, this.scratch);
    const inv = this.invNorm;
    const ok = accept
      ? (ord: number) => inv[ord] !== 0 && accept(ord)
      : (ord: number) => inv[ord] !== 0;
    const top = topK(scores, k, ok);
    const hits: VerseHit[] = new Array(top.length);
    for (let i = 0; i < top.length; i++) hits[i] = { ord: top[i].index, score: top[i].score };
    return hits;
  }

  /** Nearest neighbours of a verse (by global ordinal), excluding the verse itself. */
  similarVerses(ord: number, k: number): VerseHit[] {
    const q = this.verseVector(ord);
    return q ? this.topVerses(q, k, (o) => o !== ord) : [];
  }

  /** Unit vector of a verse, or null for an out-of-range ordinal or a verse without text. */
  verseVector(ord: number): Float32Array | null {
    if (!Number.isInteger(ord) || ord < 0 || ord >= this.verseCount) return null;
    const inv = this.invNorm[ord];
    if (inv === 0) return null;
    const d = this.dims;
    const out = new Float32Array(d);
    const o = ord * d;
    for (let j = 0; j < d; j++) out[j] = this.verses[o + j] * inv;
    return out;
  }

  private embedInto(text: string, out: Float32Array, offset: number): boolean {
    const ids = this.tokenizer.encode(text);
    if (ids.length === 0) return false;
    const d = this.dims;
    const t = this.tokens;
    const sum = this.sum;
    sum.fill(0);
    for (let i = 0; i < ids.length; i++) {
      const o = ids[i] * d;
      for (let j = 0; j < d; j++) sum[j] += t[o + j];
    }
    let ss = 0;
    for (let j = 0; j < d; j++) ss += sum[j] * sum[j];
    if (ss === 0) return false;
    const inv = 1 / Math.sqrt(ss);
    for (let j = 0; j < d; j++) out[offset + j] = sum[j] * inv;
    return true;
  }
}
