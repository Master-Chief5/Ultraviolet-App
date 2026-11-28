/**
 * The Selah search engine: pure TypeScript (no DOM, no fetch), usable in node tests and in the
 * worker. Lexical search works alone; topics, cross references and the semantic model are optional
 * layers that can be attached later with `engine.attach()`.
 *
 *   const engine = createEngine({ translation: bsb });
 *   engine.attach({ topics, xrefs, semantic });
 *   const res = engine.search({ query: 'anxiety' });
 */
import { passageText, type TranslationData, type TranslationId } from '../lib/bible';
import { BOOKS, TOTAL_VERSES, formatOrd } from '../lib/canon';
import { parseReference, suggestBooks } from '../lib/refs';
import type { TopicsIndex } from '../lib/topics';
import type { XrefIndex } from '../lib/xrefs';
import type { SemanticModel } from './semantic/embed';
import { expansionsFor } from './expansions';
import { fuse, idealScore, type RankedList } from './fusion';
import { LexicalIndex, now, type TermMatches } from './lexical';
import { parseQuery, positiveWords, type ParsedQuery, type QueryAtom, type QueryWord } from './query';
import { editDistance, stem as stemOf, titleCase, tokenize } from './text';
import { MIN_TOPIC, STRONG_TOPIC, TopicMatcher, stripFiller } from './topics-match';
import {
  REFERENCE_VERSE_CAP,
  type Correction,
  type EngineStats,
  type Highlight,
  type HitSource,
  type ParsedQueryInfo,
  type RelatedVerse,
  type SearchFilters,
  type SearchHit,
  type SearchMode,
  type SearchRequest,
  type SearchResponse,
  type Suggestion,
  type TopicDetail,
  type TopicSummary,
} from './types';

export interface EngineLayers {
  topics?: TopicsIndex;
  xrefs?: XrefIndex;
  /** null detaches the semantic layer */
  semantic?: SemanticModel | null;
}

export interface EngineData extends Omit<EngineLayers, 'semantic'> {
  semantic?: SemanticModel;
  translation: TranslationData;
  /** reuse an already built index of the same translation */
  index?: LexicalIndex;
}

export interface SearchEngine {
  readonly translation: TranslationId;
  readonly index: LexicalIndex;
  /** Attach (or replace) optional layers; `semantic: null` detaches the semantic model. */
  attach(layers: EngineLayers): void;
  search(req: SearchRequest): SearchResponse;
  suggest(prefix: string, limit?: number): Suggestion[];
  related(ord: number, limit?: number): RelatedVerse[];
  getTopic(nameOrId: string | number, limit?: number): TopicDetail | undefined;
  featuredTopics(limit?: number): TopicSummary[];
  stats(): EngineStats;
}

// ───────────────────────────── shared helpers ─────────────────────────────

const N = TOTAL_VERSES;
const BOOK_OF = (() => {
  const a = new Uint8Array(N);
  for (const b of BOOKS) a.fill(b.index, b.firstVerseOrd, b.firstVerseOrd + b.verseCount);
  return a;
})();

const matcherCache = new WeakMap<TopicsIndex, TopicMatcher>();
/** One TopicMatcher (and one set of topic-name embeddings) per topics pack, shared by engines. */
export function topicMatcherFor(topics: TopicsIndex): TopicMatcher {
  let m = matcherCache.get(topics);
  if (!m) matcherCache.set(topics, (m = new TopicMatcher(topics)));
  return m;
}

const FEATURED = [
  'anxiety', 'peace', 'hope', 'love', 'forgiveness', 'faith', 'fear', 'strength', 'grief', 'loneliness',
  'depression', 'marriage', 'money', 'patience', 'prayer', 'healing', 'joy', 'trust', 'purpose in life',
  'anger', 'temptation', 'gratitude', 'courage', 'wisdom', 'friendship', 'comfort', 'salvation', 'grace',
];

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 200;
const LEX_POOL = 400;
const SEM_POOL = 80;
const RERANK = 300;

interface Clause {
  alts: Array<{ m: TermMatches; weight: number }>;
  /** content weight for coverage (max idf of the typed alternatives) */
  idf: number;
  required: boolean;
}

interface LexResult {
  ords: number[];
  scores: Float32Array;
  /** best coverage 0..1 among results */
  bestCoverage: number;
  /** all docs satisfying required clauses (null = no requirement) */
  requiredMask: Uint8Array | null;
  /** coverage 0..1 of matched docs */
  coverage: Float32Array;
}

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

function allowedBooks(filters: SearchFilters | undefined, scope: number[] | null): Uint8Array {
  const a = new Uint8Array(66).fill(1);
  if (filters?.testament) for (const b of BOOKS) if (b.testament !== filters.testament) a[b.index] = 0;
  if (filters?.groups?.length) for (const b of BOOKS) if (!filters.groups.includes(b.group)) a[b.index] = 0;
  if (filters?.books?.length) {
    const set = new Set(filters.books);
    for (const b of BOOKS) if (!set.has(b.index)) a[b.index] = 0;
  }
  if (scope) {
    const set = new Set(scope);
    for (const b of BOOKS) if (!set.has(b.index)) a[b.index] = 0;
  }
  return a;
}

// ───────────────────────────── engine ─────────────────────────────

export function createEngine(data: EngineData): SearchEngine {
  const t = data.translation;
  const index = data.index ?? new LexicalIndex(t);
  const layers: { topics?: TopicsIndex; matcher?: TopicMatcher; xrefs?: XrefIndex; semantic?: SemanticModel } = {};

  function attach(l: EngineLayers): void {
    if (l.topics) {
      layers.topics = l.topics;
      layers.matcher = topicMatcherFor(l.topics);
    }
    if (l.xrefs) layers.xrefs = l.xrefs;
    if (l.semantic === null) layers.semantic = undefined;
    else if (l.semantic) layers.semantic = l.semantic;
    if (layers.matcher && layers.semantic) layers.matcher.attachSemantic(layers.semantic);
  }
  attach(data);

  const textOf = (s: number, e: number) => (s === e ? index.texts[s] : passageText(t, s, e));

  // ── lexical evaluation ──
  function corrections(q: ParsedQuery): Correction[] {
    const out: Correction[] = [];
    for (const w of positiveWords(q)) {
      if (w.stop || w.prefix || w.word.length < 3 || /\d/.test(w.word) || index.word(w.word) >= 0) continue;
      if (out.some((c) => c.from === w.word)) continue;
      // a real English word this translation never uses ("anxious" in the KJV) is not a typo:
      // rewriting it to a nearby corpus word ("envious") would change the meaning of the query
      if (layers.semantic?.knowsWord(w.word)) continue;
      // an unknown form of a known stem ("forgivness") is only corrected to a form of that stem
      const sameStem = index.knows(w.word) ? index.stem(w.stem) : -1;
      const max = w.word.length >= 7 ? 2 : 1;
      let best: { word: string; cost: number } | undefined;
      for (let id = 0; id < index.words.length; id++) {
        const cand = index.words[id];
        if (Math.abs(cand.length - w.word.length) > max || cand.length < 3) continue;
        if (sameStem >= 0 && index.wordStem[id] !== sameStem) continue;
        const d = editDistance(w.word, cand, max);
        if (d > max) continue;
        // two edits *and* a different first letter is a different word, not a typo ("anxious" → "envious")
        if (d >= 2 && cand[0] !== w.word[0]) continue;
        // cost: edits, a penalty for a different first letter, a small bonus for common words
        const cost = d + (cand[0] !== w.word[0] ? 0.5 : 0) - 0.1 * Math.log10(1 + index.wordFreq[id]);
        if (!best || cost < best.cost) best = { word: cand, cost };
      }
      const fromTopics = !best && sameStem < 0 ? layers.matcher?.correct(w.word) : undefined;
      const to = best?.word ?? fromTopics;
      if (to && to !== w.word) out.push({ from: w.word, to });
    }
    return out;
  }

  function buildClauses(q: ParsedQuery, mode: SearchMode, fixes: Correction[], expansions: Record<string, string[]>): Clause[] {
    if (mode === 'phrase') {
      const words = positiveWords(q);
      if (!words.length) return [];
      const atom: QueryAtom = words.length === 1 ? { type: 'word', word: words[0] } : { type: 'phrase', words, text: '' };
      const m = index.matchAtom(atom);
      return [{ alts: [{ m, weight: 1 }], idf: Math.max(m.idf, 0.5), required: true }];
    }
    const atomIsStop = (a: QueryAtom) => (a.type === 'word' ? a.word.stop && !a.word.prefix : a.words.every((w) => w.stop));
    let clauses = q.clauses;
    const content = clauses.filter((c) => !c.every(atomIsStop));
    if (!content.length) {
      // only stop words ("to be or not to be"): match them as one phrase
      const words = positiveWords(q);
      if (!words.length) return [];
      clauses = [[words.length === 1 ? { type: 'word', word: words[0] } : { type: 'phrase', words, text: '' }]];
    } else clauses = content;
    const out: Clause[] = [];
    for (const c of clauses) {
      const alts: Clause['alts'] = [];
      let idf = 0;
      let hasPhrase = false;
      for (const a of c) {
        const m = index.matchAtom(a);
        alts.push({ m, weight: 1 });
        idf = Math.max(idf, m.idf);
        if (a.type === 'phrase') hasPhrase = true;
        if (a.type === 'word' && !a.word.prefix) {
          const fix = fixes.find((f) => f.from === a.word.word);
          if (fix && mode === 'smart') {
            const fm = index.matchWord({ word: fix.to, stem: stemOf(fix.to), stop: false, prefix: false });
            alts.push({ m: fm, weight: 0.9 });
            idf = Math.max(idf, fm.idf);
          }
          if (mode === 'smart') {
            const ex = expansionsFor(fix ? stemOf(fix.to) : a.word.stem);
            if (ex.length) {
              const em = index.matchStems(ex);
              if (em.ords.length) {
                alts.push({ m: em, weight: 0.6 });
                expansions[a.word.word] = ex;
                if (!m.ords.length) idf = Math.max(idf, em.idf);
              }
            }
          }
        }
      }
      const required = mode === 'all' || (mode === 'smart' && hasPhrase && c.length === 1);
      out.push({ alts, idf: Math.max(idf, 0.3), required });
    }
    return out;
  }

  function excludedMask(q: ParsedQuery): Uint8Array | null {
    if (!q.excluded.length) return null;
    const mask = new Uint8Array(N);
    for (const a of q.excluded) {
      const m = index.matchAtom(a);
      for (let k = 0; k < m.ords.length; k++) mask[m.ords[k]] = 1;
    }
    return mask;
  }

  function lexical(clauses: Clause[], mode: SearchMode, allowed: Uint8Array, excl: Uint8Array | null): LexResult {
    const total = new Float32Array(N);
    const cov = new Float32Array(N);
    const reqHits = new Uint8Array(N);
    const best = new Float32Array(N);
    const bestW = new Float32Array(N);
    let sumIdf = 0;
    let nReq = 0;
    const touchedAll: number[] = [];
    const seen = new Uint8Array(N);
    for (const c of clauses) {
      sumIdf += c.idf;
      if (c.required) nReq++;
      const touched: number[] = [];
      for (const { m, weight } of c.alts) {
        for (let k = 0; k < m.ords.length; k++) {
          const o = m.ords[k];
          if (!allowed[BOOK_OF[o]] || (excl && excl[o])) continue;
          const v = index.bm25(m.tf[k], o, m.idf) * weight;
          if (best[o] === 0) touched.push(o);
          if (v > best[o]) {
            best[o] = v;
          }
          if (weight > bestW[o]) bestW[o] = weight;
        }
      }
      for (const o of touched) {
        total[o] += best[o];
        cov[o] += c.idf * (bestW[o] >= 1 ? 1 : bestW[o] >= 0.9 ? 0.95 : 0.7);
        if (c.required) reqHits[o]++;
        if (!seen[o]) {
          seen[o] = 1;
          touchedAll.push(o);
        }
        best[o] = 0;
        bestW[o] = 0;
      }
    }
    const ords: number[] = [];
    let requiredMask: Uint8Array | null = null;
    if (nReq) requiredMask = new Uint8Array(N);
    let bestCoverage = 0;
    const multi = clauses.length > 1;
    for (const o of touchedAll) {
      if (nReq && reqHits[o] < nReq) continue;
      if (requiredMask) requiredMask[o] = 1;
      const coverage = sumIdf > 0 ? cov[o] / sumIdf : 0;
      if (coverage > bestCoverage) bestCoverage = coverage;
      if (mode === 'smart' && multi) total[o] *= 0.2 + 0.8 * coverage * coverage;
      else if (mode === 'any' && multi) total[o] *= 0.5 + 0.5 * coverage;
      cov[o] = coverage;
      ords.push(o);
    }
    ords.sort((a, b) => total[b] - total[a] || a - b);
    return { ords, scores: total, bestCoverage, requiredMask, coverage: cov };
  }

  /** Highlight matcher built from the query: stems, wildcard words and phrases. */
  function makeHighlighter(q: ParsedQuery, mode: SearchMode, fixes: Correction[], expansions: Record<string, string[]>) {
    const stems = new Set<string>();
    const prefixes: string[] = [];
    const phrases: QueryWord[][] = [];
    const all = positiveWords(q);
    const contentOnly = all.some((w) => !w.stop);
    if (mode === 'phrase' || !contentOnly) phrases.push(all);
    for (const clause of q.clauses) {
      for (const a of clause) {
        if (a.type === 'phrase') phrases.push(a.words);
        else if (a.word.prefix) prefixes.push(a.word.word);
        else if (!a.word.stop && mode !== 'phrase') stems.add(a.word.stem);
      }
    }
    for (const f of fixes) stems.add(stemOf(f.to));
    for (const ex of Object.values(expansions)) for (const s of ex) stems.add(s);
    return (text: string): Highlight[] => {
      const toks = tokenize(text);
      const marks: Highlight[] = [];
      toks.forEach((tk, i) => {
        if (stems.has(tk.stem) || prefixes.some((p) => tk.word.startsWith(p))) marks.push([tk.start, tk.end]);
        for (const ph of phrases) {
          if (ph.length < 2 || i + ph.length > toks.length) continue;
          let okp = true;
          for (let j = 0; j < ph.length && okp; j++) {
            const w = ph[j];
            const x = toks[i + j];
            okp = w.prefix ? x.word.startsWith(w.word) : x.stem === w.stem;
          }
          if (okp) marks.push([tk.start, toks[i + ph.length - 1].end]);
        }
      });
      marks.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
      const out: Highlight[] = [];
      for (const m of marks) {
        const last = out[out.length - 1];
        if (last && m[0] <= last[1]) last[1] = Math.max(last[1], m[1]);
        else out.push([m[0], m[1]]);
      }
      return out;
    };
  }

  /** Proximity and exact-form rerank of the best lexical candidates. */
  function rerank(lex: LexResult, q: ParsedQuery): void {
    const content = positiveWords(q).filter((w) => !w.stop && !w.prefix);
    if (!content.length) return;
    const stems = content.map((w) => w.stem);
    const forms = new Set(content.map((w) => w.word));
    const top = lex.ords.slice(0, RERANK);
    for (const o of top) {
      const toks = tokenize(index.texts[o]);
      let exact = 0;
      const pos: number[][] = stems.map(() => []);
      toks.forEach((tk, i) => {
        if (forms.has(tk.word)) exact++;
        const k = stems.indexOf(tk.stem);
        if (k >= 0) pos[k].push(i);
      });
      let bonus = 1 + 0.1 * Math.min(1, exact / content.length);
      const present = pos.filter((p) => p.length);
      if (present.length >= 2) {
        // smallest window containing one position of every present term
        const evs: Array<[number, number]> = [];
        present.forEach((p, k) => p.forEach((x) => evs.push([x, k])));
        evs.sort((a, b) => a[0] - b[0]);
        const cnt = new Array<number>(present.length).fill(0);
        let have = 0;
        let lo = 0;
        let win = Infinity;
        for (let hi = 0; hi < evs.length; hi++) {
          if (cnt[evs[hi][1]]++ === 0) have++;
          while (have === present.length) {
            win = Math.min(win, evs[hi][0] - evs[lo][0] + 1);
            if (--cnt[evs[lo][1]] === 0) have--;
            lo++;
          }
        }
        if (win <= present.length + 1) bonus += 0.3;
        else if (win <= present.length + 4) bonus += 0.15;
      }
      lex.scores[o] *= bonus;
    }
    top.sort((a, b) => lex.scores[b] - lex.scores[a] || a - b);
    for (let i = 0; i < top.length; i++) lex.ords[i] = top[i];
  }

  // ── search ──
  function search(req: SearchRequest): SearchResponse {
    const t0 = now();
    const mode: SearchMode = req.mode ?? 'smart';
    const limit = clamp(Math.floor(req.limit ?? DEFAULT_LIMIT), 1, MAX_LIMIT);
    const offset = Math.max(0, Math.floor(req.offset ?? 0));
    const query = (req.query ?? '').slice(0, 500);
    const q = parseQuery(query);
    const parsed: ParsedQueryInfo = {
      words: positiveWords(q).map((w) => (w.prefix ? w.word + '*' : w.word)),
      phrases: q.clauses.flat().filter((a) => a.type === 'phrase').map((a) => (a.type === 'phrase' ? a.text : '')),
      excluded: q.excluded.map((a) => (a.type === 'word' ? a.word.word : a.text)),
      scopes: q.scopeLabels,
      unknownScopes: q.unknownScopes,
      expansions: {},
    };
    const res: SearchResponse = {
      kind: 'search',
      query,
      mode,
      translation: t.id,
      hits: [],
      total: 0,
      offset,
      limit,
      histogram: new Array<number>(66).fill(0),
      topics: [],
      corrections: [],
      parsed,
      layers: { words: true, topics: !!layers.matcher, meaning: !!layers.semantic },
      notices: [],
      timings: { totalMs: 0, wordsMs: 0, topicsMs: 0, meaningMs: 0 },
    };
    const finish = () => {
      res.timings.totalMs = round1(now() - t0);
      return res;
    };

    // reference lookup
    const ref = query.trim() ? parseReference(query) : undefined;
    if (ref) {
      const truncated = ref.endOrd - ref.startOrd + 1 > REFERENCE_VERSE_CAP;
      res.reference = { label: ref.label, startOrd: ref.startOrd, endOrd: ref.endOrd, bookIndex: ref.book.index, truncated };
      if (!req.forceSearch && ref.chapter !== undefined) {
        res.kind = 'reference';
        const end = Math.min(ref.endOrd, ref.startOrd + REFERENCE_VERSE_CAP - 1);
        const ords: number[] = [];
        for (let o = ref.startOrd; o <= end; o++) if (index.texts[o]) ords.push(o);
        res.total = ords.length;
        res.limit = req.limit ? limit : REFERENCE_VERSE_CAP;
        for (const o of ords) res.histogram[BOOK_OF[o]]++;
        res.hits = ords.slice(offset, offset + res.limit).map((o) => hit(o, o, 1, [], [], []));
        if (truncated) res.notices.push(`Showing the first ${REFERENCE_VERSE_CAP} verses of ${ref.label}.`);
        return finish();
      }
    }

    const hasContent = q.clauses.length > 0;
    if (!hasContent) {
      res.kind = 'empty';
      return finish();
    }
    const allowed = allowedBooks(req.filters, q.books);
    const excl = excludedMask(q);

    // lexical
    const tl = now();
    const fixes = corrections(q);
    res.corrections = fixes;
    if (fixes.length) {
      let dym = query;
      for (const f of fixes) dym = dym.replace(new RegExp(`\\b${escapeRe(f.from)}\\b`, 'i'), f.to);
      if (dym !== query) res.didYouMean = dym;
    }
    const clauses = buildClauses(q, mode, fixes, parsed.expansions);
    const lex = lexical(clauses, mode, allowed, excl);
    rerank(lex, q);
    res.timings.wordsMs = round1(now() - tl);
    const highlight = makeHighlighter(q, mode, fixes, parsed.expansions);

    if (mode !== 'smart') {
      let ords = lex.ords;
      res.total = ords.length;
      for (const o of ords) res.histogram[BOOK_OF[o]]++;
      const top = ords.length ? lex.scores[ords[0]] : 1;
      if (req.sort === 'canonical') ords = [...ords].sort((a, b) => a - b);
      res.hits = ords
        .slice(offset, offset + limit)
        .map((o) => hit(o, o, clamp(lex.scores[o] / (top || 1), 0, 1), ['words'], [], highlight));
      return finish();
    }

    // ── smart: topics + words + meaning ──
    const freeText = stripFiller(q.freeText) || q.freeText;
    const inScope = (s: number, e: number) => {
      for (let o = s; o <= e; o++) {
        if (excl && excl[o]) return false;
      }
      if (!allowed[BOOK_OF[s]]) return false;
      if (lex.requiredMask) {
        for (let o = s; o <= e; o++) if (lex.requiredMask[o]) return true;
        return false;
      }
      return true;
    };

    const ts = now();
    const sem = layers.semantic;
    const qVec = sem && freeText ? sem.embed(fixes.reduce((s, f) => s.replace(f.from, f.to), freeText)) : null;
    res.timings.meaningMs = round1(now() - ts);

    const tt = now();
    let topicList: RankedList | undefined;
    if (layers.matcher) {
      // topic names are translation-independent: match the words as typed (the matcher has its
      // own spelling tolerance against the topic vocabulary); corpus corrections are not applied
      const matches = layers.matcher.match(freeText, 6, fixes.length ? (sem ? sem.embed(freeText) : null) : qVec);
      res.topics = matches;
      const strong = matches.filter((m) => m.confidence >= STRONG_TOPIC);
      const used = strong.length ? strong : matches.filter((m) => m.confidence >= MIN_TOPIC).slice(0, 2);
      const val = new Map<string, { s: number; e: number; v: number; topics: string[] }>();
      for (const m of used) {
        const f = m.confidence >= STRONG_TOPIC ? m.confidence * m.confidence : m.confidence * m.confidence * 0.35;
        const ps = layers.matcher.passages(m.id);
        const max = ps.reduce((a, p) => Math.max(a, p.score), 1);
        for (const p of ps) {
          if (!inScope(p.startOrd, p.endOrd)) continue;
          const key = `${p.startOrd}-${p.endOrd}`;
          const v = f * Math.sqrt(p.score / max);
          const e = val.get(key);
          if (e) {
            e.v += v;
            if (!e.topics.includes(m.name)) e.topics.push(m.name);
          } else val.set(key, { s: p.startOrd, e: p.endOrd, v, topics: [m.name] });
        }
      }
      const items = [...val.values()].sort((a, b) => b.v - a.v || a.s - b.s);
      const bestConf = used.length ? used[0].confidence : 0;
      topicList = {
        source: 'topic',
        // a (near-)exact topic is the most reliable signal there is; weaker topics count less
        weight: bestConf >= 0.9 ? 2 * bestConf : bestConf >= STRONG_TOPIC ? 1.3 * bestConf : 0.5 * bestConf,
        items: items.map((x) => ({ startOrd: x.s, endOrd: x.e, topics: x.topics })),
      };
    }
    res.timings.topicsMs = round1(now() - tt);

    const ts2 = now();
    let semList: RankedList | undefined;
    if (sem && qVec) {
      const hits = sem.topVerses(qVec, SEM_POOL, (o) => inScope(o, o));
      const top = hits.length ? hits[0].score : 0;
      const floor = Math.max(0.2, top * 0.6);
      semList = {
        source: 'meaning',
        weight: 0.9 * clamp((top - 0.25) / 0.35, 0.15, 1),
        items: hits.filter((h) => h.score >= floor).map((h) => ({ startOrd: h.ord, endOrd: h.ord })),
      };
    }
    res.timings.meaningMs = round1(res.timings.meaningMs + now() - ts2);

    const cov = lex.coverage;
    const lexOrds = lex.ords.filter((o, i) => i < 50 || cov[o] >= 0.5).slice(0, LEX_POOL);
    const contentWords = positiveWords(q).filter((w) => !w.stop).length;
    const natural = contentWords >= 3 && !q.hasOperators;
    const lexList: RankedList = {
      source: 'words',
      weight: (q.hasOperators ? 1.3 : natural ? 0.75 : 1) * Math.pow(lex.bestCoverage, 1.5),
      items: lexOrds.map((o) => ({ startOrd: o, endOrd: o })),
    };

    const lists = [topicList, lexList, semList].filter((l): l is RankedList => !!l);
    const fused = fuse(lists);
    const ideal = idealScore(lists) || 1;
    res.total = fused.length;
    for (const c of fused) res.histogram[BOOK_OF[c.startOrd]]++;
    const ordered = req.sort === 'canonical' ? [...fused].sort((a, b) => a.startOrd - b.startOrd) : fused;
    res.hits = ordered.slice(offset, offset + limit).map((c) => {
      const sources = (['topic', 'words', 'meaning'] as HitSource[]).filter((s) => c.ranks[s] !== undefined);
      return hit(c.startOrd, c.endOrd, clamp(Math.sqrt(c.score / ideal), 0, 1), sources, c.topics, highlight);
    });
    return finish();
  }

  function hit(
    s: number,
    e: number,
    score: number,
    sources: HitSource[],
    topics: string[],
    highlight: ((text: string) => Highlight[]) | [],
  ): SearchHit {
    const text = textOf(s, e);
    return {
      key: `${s}-${e}`,
      startOrd: s,
      endOrd: e,
      bookIndex: BOOK_OF[s],
      ref: formatOrd(s, e),
      text,
      score: Math.round(score * 1000) / 1000,
      sources,
      topics,
      highlights: typeof highlight === 'function' ? highlight(text) : [],
    };
  }

  // ── suggest ──
  function suggest(prefix: string, limit = 10): Suggestion[] {
    const p = (prefix ?? '').slice(0, 100);
    const trimmed = p.trim();
    if (!trimmed) return [];
    const out: Suggestion[] = [];
    const ref = /\d/.test(trimmed) ? parseReference(trimmed) : undefined;
    if (ref && ref.chapter !== undefined) out.push({ kind: 'reference', label: ref.label, value: ref.label, id: ref.book.index });
    if (!/\d\s*[:.]/.test(trimmed)) {
      for (const b of suggestBooks(trimmed, 3)) {
        if (!out.some((s) => s.id === b.index)) out.push({ kind: 'book', label: b.name, value: b.name, id: b.index });
      }
    }
    if (layers.matcher) {
      for (const id of layers.matcher.complete(trimmed, 5)) {
        const name = layers.topics!.names[id];
        if (out.some((x) => x.label.toLowerCase() === name)) continue;
        out.push({ kind: 'topic', label: titleCase(name), value: name, id, size: layers.topics!.size(id) });
      }
    }
    const toks = tokenize(p);
    const last = toks[toks.length - 1];
    if (last && /[\p{L}\p{N}]$/u.test(p)) {
      const head = p.slice(0, last.start);
      for (const w of index.completeWord(last.word, Math.max(0, limit - out.length))) {
        const value = head + w;
        if (!out.some((s) => s.value.toLowerCase() === value.toLowerCase())) out.push({ kind: 'word', label: value, value });
      }
    }
    return out.slice(0, limit);
  }

  // ── related ──
  function related(ord: number, limit = 20): RelatedVerse[] {
    if (!Number.isInteger(ord) || ord < 0 || ord >= N) return [];
    const out: RelatedVerse[] = [];
    const covered = new Uint8Array(N);
    covered[ord] = 1;
    const xr = layers.xrefs?.refs(ord) ?? [];
    xr.forEach((r, i) => {
      for (let o = r.startOrd; o <= r.endOrd; o++) covered[o] = 1;
      out.push(rel(r.startOrd, r.endOrd, 'xref', 1 - i / (xr.length + 1)));
    });
    if (layers.semantic) {
      const room = Math.max(4, limit - out.length);
      for (const h of layers.semantic.similarVerses(ord, room + 10)) {
        if (covered[h.ord] || !index.texts[h.ord]) continue;
        covered[h.ord] = 1;
        out.push(rel(h.ord, h.ord, 'meaning', clamp(h.score, 0, 1)));
        if (out.filter((r) => r.source === 'meaning').length >= room) break;
      }
    }
    return out.slice(0, Math.max(limit, Math.min(out.length, xr.length + 4)));
  }

  function rel(s: number, e: number, source: RelatedVerse['source'], score: number): RelatedVerse {
    return { key: `${s}-${e}`, startOrd: s, endOrd: e, ref: formatOrd(s, e), text: textOf(s, e), source, score: Math.round(score * 1000) / 1000 };
  }

  // ── topics ──
  function getTopic(nameOrId: string | number, limit = 100): TopicDetail | undefined {
    const m = layers.matcher;
    if (!m || !layers.topics) return undefined;
    let id = typeof nameOrId === 'number' ? nameOrId : layers.topics.find(nameOrId);
    if (typeof nameOrId === 'string' && id < 0) {
      const best = m.match(nameOrId, 1)[0];
      if (best && best.confidence >= 0.8) id = best.id;
    }
    if (!Number.isInteger(id) || id < 0 || id >= layers.topics.count) return undefined;
    const name = layers.topics.names[id];
    const ps = m.passages(id);
    const max = ps.reduce((a, p) => Math.max(a, p.score), 1);
    return {
      id,
      name,
      title: titleCase(name),
      size: ps.length,
      passages: ps.slice(0, limit).map((p) => hit(p.startOrd, p.endOrd, p.score / max, ['topic'], [name], [])),
    };
  }

  function featuredTopics(limit = 12): TopicSummary[] {
    const m = layers.matcher;
    const topics = layers.topics;
    if (!m || !topics) return [];
    const ids: number[] = [];
    for (const n of FEATURED) {
      const id = topics.find(n);
      if (id >= 0 && !ids.includes(id)) ids.push(id);
    }
    if (ids.length < limit) {
      const byPop = [...topics.names.keys()].sort((a, b) => m.popularity[b] - m.popularity[a]);
      for (const id of byPop) {
        if (ids.length >= limit) break;
        if (!ids.includes(id)) ids.push(id);
      }
    }
    return ids.slice(0, limit).map((id) => ({ id, name: topics.names[id], title: titleCase(topics.names[id]), size: topics.size(id) }));
  }

  function stats(): EngineStats {
    let passages = 0;
    if (layers.topics) for (let i = 0; i < layers.topics.count; i++) passages += layers.topics.size(i);
    return {
      translation: t.id,
      verseCount: index.texts.filter(Boolean).length,
      wordCount: index.tokenCount,
      vocabularySize: index.words.length,
      topicCount: layers.topics?.count ?? 0,
      topicPassageCount: passages,
      buildMs: round1(index.buildMs),
      layers: { words: true, topics: !!layers.topics, meaning: !!layers.semantic, xrefs: !!layers.xrefs },
    };
  }

  return { translation: t.id, index, attach, search, suggest, related, getTopic, featuredTopics, stats };
}

function round1(x: number): number {
  return Math.round(x * 10) / 10;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Convenience for UI copy: "John 3:16" for an ordinal. */
export function refLabel(startOrd: number, endOrd = startOrd): string {
  return formatOrd(startOrd, endOrd);
}

