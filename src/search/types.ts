/**
 * Public types of the Selah search engine (worker + client). Everything the UI needs lives here.
 *
 * Coordinates: verses are global ordinals 0..31101 (see src/lib/canon.ts). A hit is an inclusive
 * verse range `startOrd..endOrd` (a single verse when they are equal).
 */
import type { BookGroup, Testament } from '../lib/canon';
import type { TranslationId } from '../lib/bible';

export type { TranslationId };

/**
 * Search modes.
 *  - 'smart'  (default) hybrid: topics + words (BM25, stemmed) + meaning (embeddings), fused.
 *  - 'all'    every word must appear (stemmed).
 *  - 'any'    any word may appear; more matches rank higher.
 *  - 'phrase' the whole query as one exact (stem-aware) phrase, stop words included.
 */
export type SearchMode = 'smart' | 'all' | 'any' | 'phrase';

/** 'relevance' (default) or canonical Bible order (Genesis → Revelation). */
export type SearchSort = 'relevance' | 'canonical';

/** Why a hit matched: a crowd-voted topic, the words of the query, or the meaning (embeddings). */
export type HitSource = 'topic' | 'words' | 'meaning';

/** Restrict results. All given filters are intersected (and with any in: scopes in the query). */
export interface SearchFilters {
  testament?: Testament;
  /** book groups from canon.ts, e.g. ['gospels', 'paul'] */
  groups?: BookGroup[];
  /** book indexes 0..65 */
  books?: number[];
}

export interface SearchRequest {
  /** what the user typed; see QUERY_SYNTAX for the query language */
  query: string;
  /** default 'bsb' */
  translation?: TranslationId;
  /** default 'smart' */
  mode?: SearchMode;
  filters?: SearchFilters;
  /** default 'relevance' */
  sort?: SearchSort;
  /** page size, default 20, max 200 */
  limit?: number;
  /** default 0 */
  offset?: number;
  /** true: never answer with a reference lookup, always search the words */
  forceSearch?: boolean;
}

/** [start, end) character offsets into SearchHit.text. */
export type Highlight = [start: number, end: number];

export interface SearchHit {
  /** stable key for React lists: `${startOrd}-${endOrd}` */
  key: string;
  startOrd: number;
  endOrd: number;
  /** 0..65 (book of startOrd) */
  bookIndex: number;
  /** "John 3:16" / "Romans 8:28–30" */
  ref: string;
  /** text of the range in the active translation (verses joined by a space) */
  text: string;
  /** 0..1, for display (relevance bar); 1 for reference lookups */
  score: number;
  /** why it matched */
  sources: HitSource[];
  /** names of matched topics that contributed this passage (lower-case, as in the data) */
  topics: string[];
  /** stem-aware word/phrase matches inside `text`, sorted, non-overlapping */
  highlights: Highlight[];
}

/** A topic the query was matched to. */
export interface TopicMatch {
  /** index into the topics pack */
  id: number;
  /** lower-case name as in the data ("fear of the future") */
  name: string;
  /** display name ("Fear of the Future") */
  title: string;
  /** 0..1 calibrated confidence. >= 0.5 means the topic contributed strongly. */
  confidence: number;
  /** how it matched */
  via: Array<'exact' | 'words' | 'fuzzy' | 'meaning'>;
  /** number of passages in the topic */
  size: number;
}

/** A reference the query parsed as (also given for bare book names that were searched instead). */
export interface ReferenceInfo {
  label: string;
  startOrd: number;
  endOrd: number;
  bookIndex: number;
  /** passage longer than REFERENCE_VERSE_CAP: only the first verses are returned */
  truncated: boolean;
}

/** How the query was understood (for chips / explanations). */
export interface ParsedQueryInfo {
  /** positive words (folded) */
  words: string[];
  phrases: string[];
  excluded: string[];
  /** recognised in: scopes, as display names ("Psalms", "New Testament") */
  scopes: string[];
  /** in: values that were not recognised (ignored) */
  unknownScopes: string[];
  /** words expanded with modern→biblical vocabulary in smart mode, e.g. { anxiety: ['anxious','worry'] } */
  expansions: Record<string, string[]>;
}

export interface Correction {
  from: string;
  to: string;
}

export interface SearchResponse {
  /** 'reference': the query was a Bible reference and hits are its verses; 'empty': blank query */
  kind: 'search' | 'reference' | 'empty';
  query: string;
  mode: SearchMode;
  translation: TranslationId;
  hits: SearchHit[];
  /** size of the whole (filtered) result set */
  total: number;
  offset: number;
  limit: number;
  /** length 66: hits per book over the whole filtered result set (by start verse) */
  histogram: number[];
  /** topics the query matched, best first (smart mode) */
  topics: TopicMatch[];
  /** "Did you mean …" — the query with corrections applied, when some words have no matches */
  didYouMean?: string;
  corrections: Correction[];
  reference?: ReferenceInfo;
  parsed: ParsedQueryInfo;
  /** which layers were available when answering */
  layers: { words: boolean; topics: boolean; meaning: boolean };
  /** human-readable notes ("Showing the first 200 verses of Psalm 119") */
  notices: string[];
  timings: { totalMs: number; wordsMs: number; topicsMs: number; meaningMs: number };
}

export type SuggestionKind = 'reference' | 'book' | 'topic' | 'word';

export interface Suggestion {
  kind: SuggestionKind;
  /** text to show */
  label: string;
  /** full query text to put in the box when picked */
  value: string;
  /** reference/book: book index; topic: topic id */
  id?: number;
  /** topics: number of passages */
  size?: number;
}

export interface RelatedVerse {
  key: string;
  startOrd: number;
  endOrd: number;
  ref: string;
  text: string;
  /** 'xref': cross reference (Treasury of Scripture Knowledge via OpenBible.info); 'meaning': nearest by embedding */
  source: 'xref' | 'meaning';
  /** 0..1 */
  score: number;
}

export interface TopicSummary {
  id: number;
  name: string;
  title: string;
  size: number;
}

export interface TopicDetail extends TopicSummary {
  /** passages best first, with text in the active translation */
  passages: SearchHit[];
}

export interface EngineStats {
  translation: TranslationId;
  verseCount: number;
  wordCount: number;
  vocabularySize: number;
  topicCount: number;
  topicPassageCount: number;
  buildMs: number;
  layers: { words: boolean; topics: boolean; meaning: boolean; xrefs: boolean };
}

export type LayerState = 'idle' | 'loading' | 'ready' | 'error';

/** Readiness of the worker's data layers. */
export interface EngineStatus {
  lexical: LayerState;
  topics: LayerState;
  semantic: LayerState;
  xrefs: LayerState;
  /** 0..1 download progress of the semantic pack while it loads */
  progress?: number;
  /** last error message, if any layer failed */
  error?: string;
  /** translations whose word index is built */
  translations: TranslationId[];
  semanticEnabled: boolean;
}

/** Most verses a reference lookup returns (Psalm 119 has 176). */
export const REFERENCE_VERSE_CAP = 200;

/** Query-language help sheet for the UI. */
export interface QuerySyntaxEntry {
  syntax: string;
  meaning: string;
  example: string;
}

export const QUERY_SYNTAX: readonly QuerySyntaxEntry[] = [
  { syntax: 'words', meaning: 'Find verses on a topic or with these words (smart search)', example: 'peace in anxiety' },
  { syntax: '"exact phrase"', meaning: 'Words together in this order', example: '"love your enemies"' },
  { syntax: '-word', meaning: 'Leave out verses with this word', example: 'love -money' },
  { syntax: '-"phrase"', meaning: 'Leave out verses with this phrase', example: 'faith -"faith alone"' },
  { syntax: 'a OR b', meaning: 'Either word (OR in capitals, or |)', example: 'joy OR gladness' },
  { syntax: 'prefix*', meaning: 'Any word starting with this', example: 'redeem*' },
  { syntax: 'in:book', meaning: 'Only in a book (any name or abbreviation)', example: 'shepherd in:psalms' },
  { syntax: 'in:ot  in:nt', meaning: 'Only in the Old or New Testament', example: 'covenant in:nt' },
  {
    syntax: 'in:group',
    meaning: 'Only in a group: law, history, wisdom, prophets, major-prophets, minor-prophets, gospels, acts, paul, letters, revelation',
    example: 'kingdom in:gospels',
  },
  { syntax: 'John 3:16', meaning: 'Go straight to a passage', example: 'Ps 23' },
];
