/**
 * Matches a free-text query to OpenBible topic names: exact/normalised name, stemmed word overlap,
 * typo-tolerant word matching, and (when the semantic pack is attached) embedding similarity
 * between the query and every topic name. Produces a calibrated confidence in 0..1.
 */
import type { TopicsIndex, TopicPassage } from '../lib/topics';
import { dotRows, topK, type SemanticModel } from './semantic/embed';
import { editDistance, isStopWord, titleCase, tokenize } from './text';
import type { TopicMatch } from './types';

/** Words that say little about a topic ("feeling lonely" ≈ "lonely"). */
const WEAK = new Set(['feel', 'feeling', 'feelings', 'deal', 'dealing', 'help', 'need', 'want', 'way', 'ways', 'god', 'lord', 'jesus', 'christ', 'bible', 'verse', 'verses', 'life', 'people', 'person']);

/** Confidence at which a topic contributes strongly to results. */
export const STRONG_TOPIC = 0.5;
/** Lowest confidence reported. */
export const MIN_TOPIC = 0.35;

interface TopicEntry {
  name: string;
  stems: string[];
  /** content stems (weak words removed) */
  content: Set<string>;
  normStems: string;
}

/** Cheap leading-phrase cleanup: "bible verses about anxiety" → "anxiety". */
export function stripFiller(text: string): string {
  return text
    .toLowerCase()
    .replace(
      /^\s*(?:what\s+(?:does|do)\s+(?:the\s+)?(?:bible|scripture|god|jesus)\s+(?:say|teach|says)\s+(?:about|on|regarding)\s+|(?:(?:bible|scripture)\s+)?(?:verses?|passages?|scriptures?)\s+(?:about|on|for|regarding|concerning|when|of|to)\s+|(?:bible|scripture)\s+(?:about|on)\s+)/,
      '',
    )
    .trim();
}

export class TopicMatcher {
  readonly topics: TopicsIndex;
  readonly popularity: Float32Array;
  private readonly entries: TopicEntry[];
  private readonly byStem = new Map<string, number[]>();
  private readonly byNormStems = new Map<string, number>();
  /** topic vocabulary (folded words) → stem, for fuzzy matching */
  private readonly vocab: Array<{ word: string; stem: string }>;
  private semantic?: SemanticModel;
  private nameVectors?: Float32Array;
  private readonly passageCache = new Map<number, TopicPassage[]>();

  constructor(topics: TopicsIndex) {
    this.topics = topics;
    this.popularity = new Float32Array(topics.count);
    const vocab = new Map<string, string>();
    this.entries = topics.names.map((name, i) => {
      const toks = tokenize(name);
      for (const t of toks) vocab.set(t.word, t.stem);
      const stems = toks.filter((t) => !isStopWord(t.word)).map((t) => t.stem);
      const content = new Set(toks.filter((t) => !isStopWord(t.word) && !WEAK.has(t.word)).map((t) => t.stem));
      const normStems = [...new Set(stems)].sort().join(' ');
      if (normStems && !this.byNormStems.has(normStems)) this.byNormStems.set(normStems, i);
      for (const s of new Set(stems)) {
        let l = this.byStem.get(s);
        if (!l) this.byStem.set(s, (l = []));
        l.push(i);
      }
      let pop = 0;
      for (const p of topics.passages(i)) pop += p.score;
      this.popularity[i] = Math.log1p(pop) + Math.log1p(topics.size(i));
      return { name, stems, content, normStems };
    });
    this.vocab = [...vocab].map(([word, s]) => ({ word, stem: s }));
  }

  /** Attach the semantic model: embeds every topic name once (≈40 ms). */
  attachSemantic(model: SemanticModel): void {
    if (this.semantic === model) return;
    this.semantic = model;
    this.nameVectors = model.embedMany(this.topics.names);
  }

  get hasSemantic(): boolean {
    return !!this.nameVectors;
  }

  /** Cached passages of a topic (best first). */
  passages(id: number): TopicPassage[] {
    let p = this.passageCache.get(id);
    if (!p) this.passageCache.set(id, (p = this.topics.passages(id)));
    return p;
  }

  summary(id: number, confidence: number, via: TopicMatch['via']): TopicMatch {
    const name = this.topics.names[id];
    return { id, name, title: titleCase(name), confidence, via, size: this.topics.size(id) };
  }

  /**
   * Best matching topics for a query, confidence-sorted (ties: popularity).
   * `queryVector` is the query embedding if the caller already computed it.
   */
  match(query: string, limit = 5, queryVector?: Float32Array | null): TopicMatch[] {
    const text = stripFiller(query);
    const toks = tokenize(text);
    if (!toks.length) return [];
    const qStems = [...new Set(toks.filter((t) => !isStopWord(t.word)).map((t) => t.stem))];
    const qContent = new Set(toks.filter((t) => !isStopWord(t.word) && !WEAK.has(t.word)).map((t) => t.stem));
    const scores = new Map<number, { conf: number; via: Set<TopicMatch['via'][number]> }>();
    const bump = (id: number, conf: number, via: TopicMatch['via'][number]) => {
      const e = scores.get(id);
      if (!e) scores.set(id, { conf, via: new Set([via]) });
      else {
        if (conf > e.conf) e.conf = conf;
        e.via.add(via);
      }
    };

    // exact (normalised) and stem-set equality
    const exact = this.topics.find(text);
    if (exact >= 0) bump(exact, 1, 'exact');
    const ns = [...new Set(qStems)].sort().join(' ');
    const sameStems = ns ? this.byNormStems.get(ns) : undefined;
    if (sameStems !== undefined && sameStems !== exact) bump(sameStems, 0.93, 'exact');

    // stem overlap with fuzzy fallback for unknown words
    const matched = new Map<string, number>(); // query stem → weight (1 exact, .85 fuzzy)
    for (const t of toks) {
      if (isStopWord(t.word) || WEAK.has(t.word)) continue;
      if (this.byStem.has(t.stem)) {
        matched.set(t.stem, 1);
        continue;
      }
      if (t.word.length < 4) continue;
      // a correctly spelt word that no topic name uses ("anxious") is left to the meaning layer;
      // fuzzing it onto a look-alike ("envious") would match an unrelated topic
      if (this.semantic?.knowsWord(t.word)) continue;
      const max = t.word.length >= 7 ? 2 : 1;
      let best: { stem: string; d: number } | undefined;
      for (const v of this.vocab) {
        if (Math.abs(v.word.length - t.word.length) > max) continue;
        const d = editDistance(t.word, v.word, max);
        if (d >= 2 && v.word[0] !== t.word[0]) continue; // "nothing" is not a typo of "tithing"
        if (d <= max && (!best || d < best.d)) best = { stem: v.stem, d };
      }
      if (best) matched.set(best.stem, best.d === 1 ? 0.85 : 0.75);
    }
    const qn = Math.max(1, qContent.size);
    for (const [s, w] of matched) {
      for (const id of this.byStem.get(s) ?? []) {
        if (scores.has(id) && scores.get(id)!.via.has('words')) continue;
        const e = this.entries[id];
        if (scores.get(id)?.conf === 1) continue;
        let hit = 0;
        for (const [s2, w2] of matched) if (e.content.has(s2)) hit += w2;
        const tn = Math.max(1, e.content.size);
        const dice = (2 * hit) / (qn + tn);
        const fuzzy = w < 1;
        bump(id, Math.min(0.92, 0.95 * dice), fuzzy ? 'fuzzy' : 'words');
      }
    }

    // embeddings
    if (this.nameVectors && this.semantic) {
      const qv = queryVector === undefined ? this.semantic.embed(text) : queryVector;
      if (qv) {
        const sims = dotRows(this.nameVectors, this.semantic.dims, qv);
        for (const h of topK(sims, 24)) {
          const conf = Math.max(0, Math.min(1, (h.score - 0.62) / 0.36));
          if (conf > 0.1) {
            const e = scores.get(h.index);
            if (e && e.conf > 0.3) {
              // agreement between words and meaning
              e.conf = Math.min(1, Math.max(e.conf, conf) + 0.12 * Math.min(e.conf, conf));
              e.via.add('meaning');
            } else bump(h.index, conf * 0.92, 'meaning');
          }
        }
      }
    }

    const out: TopicMatch[] = [];
    for (const [id, e] of scores) {
      if (e.conf >= MIN_TOPIC) out.push(this.summary(id, round(e.conf), [...e.via]));
    }
    out.sort((a, b) => b.confidence - a.confidence || this.popularity[b.id] - this.popularity[a.id]);
    return out.slice(0, limit);
  }

  /** Topic names for autocomplete: prefix matches, then word-prefix, then substring; by popularity. */
  complete(prefix: string, limit: number): number[] {
    const p = prefix.toLowerCase().trim().replace(/\s+/g, ' ');
    if (p.length < 2) return [];
    const tiers: number[][] = [[], [], []];
    const names = this.topics.names;
    for (let i = 0; i < names.length; i++) {
      const n = names[i];
      if (n.startsWith(p)) tiers[0].push(i);
      else if (n.includes(' ' + p)) tiers[1].push(i);
      else if (p.length >= 3 && n.includes(p)) tiers[2].push(i);
    }
    const pop = this.popularity;
    const out: number[] = [];
    for (const t of tiers) {
      t.sort((a, b) => pop[b] - pop[a] || names[a].length - names[b].length);
      out.push(...t);
      if (out.length >= limit) break;
    }
    return out.slice(0, limit);
  }

  /** Stems used anywhere in topic names (for "did you mean" fallbacks). */
  knowsStem(s: string): boolean {
    return this.byStem.has(s);
  }

  /** Closest topic-vocabulary word to a misspelt word. */
  correct(word: string): string | undefined {
    if (word.length < 4 || this.semantic?.knowsWord(word)) return undefined;
    const max = word.length >= 7 ? 2 : 1;
    let best: { w: string; d: number } | undefined;
    for (const v of this.vocab) {
      const d = editDistance(word, v.word, max);
      if (d >= 2 && v.word[0] !== word[0]) continue;
      if (d <= max && (!best || d < best.d)) best = { w: v.word, d };
    }
    return best?.w;
  }
}

function round(x: number): number {
  return Math.round(x * 1000) / 1000;
}

