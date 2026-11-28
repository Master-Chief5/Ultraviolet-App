/**
 * URL ⇄ search state codec. The URL is the source of truth for the search screen:
 *   /search?q=anxiety&mode=all&t=nt&g=gospels,paul&b=JHN,ROM&sort=canonical&topic=anxiety&words=1
 * Unknown or malformed values are dropped (never thrown on).
 */
import { BOOKS, GROUPS, getBook, type BookGroup, type Testament } from '@/lib/canon';
import type { SearchFilters, SearchMode, SearchSort } from '@/search';

export interface SearchState {
  q: string;
  mode: SearchMode;
  testament?: Testament;
  groups: BookGroup[];
  /** book indexes 0..65, sorted, unique */
  books: number[];
  sort: SearchSort;
  /** open topic view (topic name as in the data) */
  topic?: string;
  /** search the words even when the query parses as a reference */
  force: boolean;
}

export const MODES: readonly SearchMode[] = ['smart', 'all', 'any', 'phrase'];
const GROUP_IDS = new Set<string>(GROUPS.map((g) => g.id));
const MAX_Q = 200;

export const EMPTY_STATE: SearchState = { q: '', mode: 'smart', groups: [], books: [], sort: 'relevance', force: false };

function list(raw: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseSearchState(sp: URLSearchParams): SearchState {
  const q = (sp.get('q') ?? '').slice(0, MAX_Q);
  const modeRaw = sp.get('mode');
  const mode = (MODES as readonly string[]).includes(modeRaw ?? '') ? (modeRaw as SearchMode) : 'smart';
  const t = (sp.get('t') ?? '').toLowerCase();
  const testament: Testament | undefined = t === 'ot' ? 'OT' : t === 'nt' ? 'NT' : undefined;
  const groups = [...new Set(list(sp.get('g')).map((g) => g.toLowerCase()))].filter((g): g is BookGroup =>
    GROUP_IDS.has(g),
  );
  const books = [
    ...new Set(
      list(sp.get('b'))
        .map((id) => getBook(id.toUpperCase())?.index)
        .filter((i): i is number => i !== undefined),
    ),
  ].sort((a, b) => a - b);
  const sort: SearchSort = sp.get('sort') === 'canonical' ? 'canonical' : 'relevance';
  const topicRaw = (sp.get('topic') ?? '').trim().slice(0, MAX_Q);
  return {
    q,
    mode,
    testament,
    groups,
    books,
    sort,
    topic: topicRaw || undefined,
    force: sp.get('words') === '1',
  };
}

/** Canonical query string for a state (defaults omitted, stable order). */
export function toSearchParams(s: SearchState): URLSearchParams {
  const sp = new URLSearchParams();
  if (s.q) sp.set('q', s.q);
  if (s.mode !== 'smart') sp.set('mode', s.mode);
  if (s.testament) sp.set('t', s.testament.toLowerCase());
  if (s.groups.length) sp.set('g', s.groups.join(','));
  if (s.books.length) sp.set('b', s.books.map((i) => BOOKS[i].id).join(','));
  if (s.sort !== 'relevance') sp.set('sort', s.sort);
  if (s.topic) sp.set('topic', s.topic);
  if (s.force) sp.set('words', '1');
  return sp;
}

export function filtersOf(s: SearchState): SearchFilters | undefined {
  if (!s.testament && !s.groups.length && !s.books.length) return undefined;
  const f: SearchFilters = {};
  if (s.testament) f.testament = s.testament;
  if (s.groups.length) f.groups = [...s.groups];
  if (s.books.length) f.books = [...s.books];
  return f;
}

export function hasFilters(s: SearchState): boolean {
  return Boolean(s.testament || s.groups.length || s.books.length);
}

/** Identity of the result set (everything but pagination). */
export function resultKey(s: SearchState, translation: string): string {
  return JSON.stringify([s.q.trim(), s.mode, s.testament ?? '', s.groups, s.books, s.sort, s.force, translation]);
}

export function clearFilters(s: SearchState): SearchState {
  return { ...s, testament: undefined, groups: [], books: [] };
}
