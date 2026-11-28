/**
 * Inverted index over every verse of one translation, in typed arrays, with BM25 scoring and
 * positional phrase matching. Pure (no DOM, no fetch).
 *
 * Postings are grouped by stem; inside a stem they are sorted by verse ordinal then position.
 */
import type { TranslationData } from '../lib/bible';
import { BOOKS } from '../lib/canon';
import { forEachWord, isStopWord, stem as stemOf } from './text';
import type { QueryAtom, QueryWord } from './query';

const K1 = 1.2;
const B = 0.6;
/** most surface words a wildcard expands to */
const MAX_PREFIX_WORDS = 300;

/** Per-verse term frequencies of one evaluated atom. `ords` are unique (not necessarily sorted). */
export interface TermMatches {
  ords: Int32Array;
  tf: Uint16Array;
  /** inverse document frequency of the atom (phrases: sum over their content words) */
  idf: number;
  /** surface words matched (wildcards) — for highlights */
  words?: string[];
}

const EMPTY: TermMatches = { ords: new Int32Array(0), tf: new Uint16Array(0), idf: 0 };

export class LexicalIndex {
  readonly verseCount: number;
  /** verse texts by ordinal */
  readonly texts: string[];
  readonly words: string[];
  readonly wordFreq: Uint32Array;
  readonly wordStem: Int32Array;
  readonly stems: string[];
  readonly stemOff: Uint32Array;
  readonly postOrd: Uint16Array;
  readonly postPos: Uint16Array;
  readonly postWord: Uint32Array;
  readonly stemDf: Uint32Array;
  readonly docLen: Uint16Array;
  readonly avgLen: number;
  readonly tokenCount: number;
  readonly buildMs: number;
  /** word ids sorted alphabetically (prefix search) */
  private readonly sortedWords: Uint32Array;
  private readonly wordId: Map<string, number>;
  private readonly stemId: Map<string, number>;
  private readonly scratch: Uint16Array;

  constructor(data: TranslationData) {
    const t0 = now();
    const texts: string[] = [];
    for (const b of BOOKS) {
      const chapters = data.books[b.index] ?? [];
      for (let c = 0; c < b.chapterCount; c++) {
        const vs = chapters[c] ?? [];
        for (let v = 0; v < b.verses[c]; v++) texts.push(vs[v] ?? '');
      }
    }
    this.texts = texts;
    const N = texts.length;
    this.verseCount = N;

    const wordId = new Map<string, number>();
    const words: string[] = [];
    const wordStemArr: number[] = [];
    const stemId = new Map<string, number>();
    const stems: string[] = [];
    let cap = 1 << 20;
    let tokWord = new Uint32Array(cap);
    let tokOrd = new Uint16Array(cap);
    let tokPos = new Uint16Array(cap);
    let n = 0;
    const docLen = new Uint16Array(N);
    for (let ord = 0; ord < N; ord++) {
      let pos = 0;
      forEachWord(texts[ord], (w) => {
        let id = wordId.get(w);
        if (id === undefined) {
          id = words.length;
          wordId.set(w, id);
          words.push(w);
          const st = stemOf(w);
          let sid = stemId.get(st);
          if (sid === undefined) {
            sid = stems.length;
            stemId.set(st, sid);
            stems.push(st);
          }
          wordStemArr.push(sid);
        }
        if (n === cap) {
          cap *= 2;
          const w2 = new Uint32Array(cap);
          w2.set(tokWord);
          tokWord = w2;
          const o2 = new Uint16Array(cap);
          o2.set(tokOrd);
          tokOrd = o2;
          const p2 = new Uint16Array(cap);
          p2.set(tokPos);
          tokPos = p2;
        }
        tokWord[n] = id;
        tokOrd[n] = ord;
        tokPos[n] = pos < 65535 ? pos : 65535;
        n++;
        pos++;
      });
      docLen[ord] = Math.min(pos, 65535);
    }
    const wordStem = Int32Array.from(wordStemArr);
    const S = stems.length;
    const wordFreq = new Uint32Array(words.length);
    const stemOff = new Uint32Array(S + 1);
    for (let k = 0; k < n; k++) {
      wordFreq[tokWord[k]]++;
      stemOff[wordStem[tokWord[k]] + 1]++;
    }
    for (let s = 0; s < S; s++) stemOff[s + 1] += stemOff[s];
    const fill = stemOff.slice(0, S);
    const postOrd = new Uint16Array(n);
    const postPos = new Uint16Array(n);
    const postWord = new Uint32Array(n);
    const stemDf = new Uint32Array(S);
    const lastDoc = new Int32Array(S).fill(-1);
    for (let k = 0; k < n; k++) {
      const w = tokWord[k];
      const s = wordStem[w];
      const at = fill[s]++;
      postOrd[at] = tokOrd[k];
      postPos[at] = tokPos[k];
      postWord[at] = w;
      if (lastDoc[s] !== tokOrd[k]) {
        lastDoc[s] = tokOrd[k];
        stemDf[s]++;
      }
    }
    let total = 0;
    for (let ord = 0; ord < N; ord++) total += docLen[ord];
    this.words = words;
    this.wordFreq = wordFreq;
    this.wordStem = wordStem;
    this.stems = stems;
    this.stemOff = stemOff;
    this.postOrd = postOrd;
    this.postPos = postPos;
    this.postWord = postWord;
    this.stemDf = stemDf;
    this.docLen = docLen;
    this.avgLen = total / Math.max(1, N - countEmpty(docLen));
    this.tokenCount = n;
    this.wordId = wordId;
    this.stemId = stemId;
    const sorted = Uint32Array.from(words.keys());
    sorted.sort((a, b) => (words[a] < words[b] ? -1 : words[a] > words[b] ? 1 : 0));
    this.sortedWords = sorted;
    this.scratch = new Uint16Array(N);
    this.buildMs = now() - t0;
  }

  /** Id of a folded word, or -1. */
  word(w: string): number {
    return this.wordId.get(w) ?? -1;
  }

  /** Id of a stem, or -1. */
  stem(s: string): number {
    return this.stemId.get(s) ?? -1;
  }

  idf(df: number): number {
    const N = this.verseCount;
    return Math.log(1 + (N - df + 0.5) / (df + 0.5));
  }

  /** Word ids starting with a prefix, most frequent first. */
  prefixWords(prefix: string, limit = MAX_PREFIX_WORDS): number[] {
    const sw = this.sortedWords;
    const words = this.words;
    let lo = 0;
    let hi = sw.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (words[sw[mid]] < prefix) lo = mid + 1;
      else hi = mid;
    }
    const out: number[] = [];
    for (let k = lo; k < sw.length && words[sw[k]].startsWith(prefix); k++) out.push(sw[k]);
    out.sort((a, b) => this.wordFreq[b] - this.wordFreq[a]);
    return out.slice(0, limit);
  }

  /** Evaluate one query word (stem match; a wildcard matches word forms by prefix). */
  matchWord(q: QueryWord): TermMatches {
    if (q.prefix) {
      const ids = this.prefixWords(q.word);
      if (!ids.length) return EMPTY;
      const allowed = new Set(ids);
      const stemSet = new Set(ids.map((id) => this.wordStem[id]));
      const r = this.collect([...stemSet], (w) => allowed.has(w));
      r.words = ids.map((id) => this.words[id]);
      return r;
    }
    const sid = this.stem(q.stem);
    if (sid < 0) return EMPTY;
    return this.collect([sid]);
  }

  /** Evaluate a list of alternative stems as one term (used for vocabulary expansions). */
  matchStems(stems: string[]): TermMatches {
    const ids = stems.map((s) => this.stem(s)).filter((s) => s >= 0);
    return ids.length ? this.collect([...new Set(ids)]) : EMPTY;
  }

  private collect(stemIds: number[], accept?: (wordId: number) => boolean): TermMatches {
    const sc = this.scratch;
    const touched: number[] = [];
    for (const s of stemIds) {
      for (let k = this.stemOff[s], end = this.stemOff[s + 1]; k < end; k++) {
        if (accept && !accept(this.postWord[k])) continue;
        const o = this.postOrd[k];
        if (sc[o] === 0) touched.push(o);
        if (sc[o] < 65535) sc[o]++;
      }
    }
    const ords = Int32Array.from(touched);
    const tf = new Uint16Array(ords.length);
    for (let k = 0; k < ords.length; k++) {
      tf[k] = sc[ords[k]];
      sc[ords[k]] = 0;
    }
    return { ords, tf, idf: this.idf(ords.length) };
  }

  /** Verses containing the words consecutively (stem-aware; stop words included). */
  matchPhrase(words: QueryWord[]): TermMatches {
    if (!words.length) return EMPTY;
    if (words.length === 1) return this.matchWord(words[0]);
    const lists: Array<{ i: number; stems: number[]; accept?: Set<number>; size: number }> = [];
    for (let i = 0; i < words.length; i++) {
      const q = words[i];
      if (q.prefix) {
        const ids = this.prefixWords(q.word);
        if (!ids.length) return EMPTY;
        const stems = [...new Set(ids.map((id) => this.wordStem[id]))];
        lists.push({ i, stems, accept: new Set(ids), size: stems.reduce((a, s) => a + this.stemOff[s + 1] - this.stemOff[s], 0) });
      } else {
        const sid = this.stem(q.stem);
        if (sid < 0) return EMPTY;
        lists.push({ i, stems: [sid], size: this.stemOff[sid + 1] - this.stemOff[sid] });
      }
    }
    lists.sort((a, b) => a.size - b.size);
    // key = ord * 4096 + (pos - i + 2048): the phrase start position
    const keysOf = (l: (typeof lists)[number], filter?: Set<number>): Set<number> => {
      const out = new Set<number>();
      for (const s of l.stems) {
        for (let k = this.stemOff[s], end = this.stemOff[s + 1]; k < end; k++) {
          if (l.accept && !l.accept.has(this.postWord[k])) continue;
          const key = this.postOrd[k] * 4096 + (this.postPos[k] - l.i + 2048);
          if (!filter || filter.has(key)) out.add(key);
        }
      }
      return out;
    };
    let keys = keysOf(lists[0]);
    for (let j = 1; j < lists.length && keys.size; j++) keys = keysOf(lists[j], keys);
    const counts = new Map<number, number>();
    for (const key of keys) {
      const o = Math.floor(key / 4096);
      counts.set(o, (counts.get(o) ?? 0) + 1);
    }
    const ords = Int32Array.from(counts.keys());
    const tf = Uint16Array.from(counts.values());
    let idf = 0;
    for (const w of words) {
      if (w.stop) continue;
      const sid = this.stem(w.stem);
      idf += sid >= 0 ? this.idf(this.stemDf[sid]) : 0;
    }
    // a phrase is rarer than its words: never below the idf of its own match count
    idf = Math.max(idf, this.idf(ords.length));
    return { ords, tf, idf };
  }

  matchAtom(a: QueryAtom): TermMatches {
    return a.type === 'word' ? this.matchWord(a.word) : this.matchPhrase(a.words);
  }

  /** BM25 weight of a term frequency in a verse. */
  bm25(tf: number, ord: number, idf: number): number {
    const dl = this.docLen[ord] || this.avgLen;
    return (idf * (tf * (K1 + 1))) / (tf + K1 * (1 - B + (B * dl) / this.avgLen));
  }

  /** Whether a folded word exists in the corpus (exact form or same stem). */
  knows(word: string): boolean {
    return this.wordId.has(word) || this.stemId.has(stemOf(word));
  }

  /** Frequent corpus words starting with a prefix (stop words skipped), for autocomplete. */
  completeWord(prefix: string, limit: number): string[] {
    if (prefix.length < 2) return [];
    return this.prefixWords(prefix, 200)
      .filter((id) => !isStopWord(this.words[id]) && this.words[id] !== prefix && this.words[id].length > 2)
      .slice(0, limit)
      .map((id) => this.words[id]);
  }
}

function countEmpty(docLen: Uint16Array): number {
  let e = 0;
  for (let i = 0; i < docLen.length; i++) if (docLen[i] === 0) e++;
  return e;
}

export function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
