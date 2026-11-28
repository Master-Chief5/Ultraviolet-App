import { useCallback, useEffect, useRef, useState } from 'react';
import type { SearchClient } from '@/search/client';
import type { EngineStatus, SearchHit, SearchResponse, TopicDetail, TopicSummary, TranslationId } from '@/search/types';
import { filtersOf, resultKey, type SearchState } from './lib/url';
import { loadRecent, pushRecent, removeRecent, saveRecent } from './lib/recent';

export const PAGE_SIZE = 20;

export function isAbort(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { name?: string }).name === 'AbortError';
}

function asError(e: unknown): Error {
  return e instanceof Error ? e : new Error(String(e));
}

export function useEngineStatus(client: SearchClient): EngineStatus {
  const [status, setStatus] = useState<EngineStatus>(() => client.status);
  useEffect(() => client.onStatus(setStatus), [client]);
  return status;
}

export interface ResultsState {
  /** the response the hits belong to (may be stale while a refinement loads) */
  resp?: SearchResponse;
  hits: SearchHit[];
  /** key of `resp` */
  key?: string;
  /** a request for the current key is in flight */
  loading: boolean;
  /** shown results belong to a previous query */
  stale: boolean;
  error?: Error;
  loadingMore: boolean;
  moreError?: Error;
  loadMore: () => void;
  retry: () => void;
}

/** Runs the search for the URL state; latest wins; keeps previous results while refining. */
export function useSearchResults(client: SearchClient, state: SearchState, translation: TranslationId): ResultsState {
  const q = state.q.trim();
  const key = resultKey(state, translation);
  const [data, setData] = useState<{ key: string; resp: SearchResponse; hits: SearchHit[] } | undefined>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | undefined>();
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<Error | undefined>();
  const [attempt, setAttempt] = useState(0);
  const stateRef = useRef(state);
  stateRef.current = state;
  // Smart search gets better as topics and the meaning model arrive in the background: run the
  // current query again when one becomes ready, so results never stay stuck on a partial engine.
  const [layers, setLayers] = useState('');
  useEffect(
    () =>
      client.onStatus((st) =>
        setLayers(`${st.topics === 'ready' ? 't' : ''}${st.semantic === 'ready' && st.semanticEnabled ? 'm' : ''}`),
      ),
    [client],
  );
  const layerKey = state.mode === 'smart' ? layers : '';

  useEffect(() => {
    if (!q) {
      setData(undefined);
      setError(undefined);
      setLoading(false);
      return;
    }
    let alive = true;
    const s = stateRef.current;
    setLoading(true);
    setError(undefined);
    setLoadingMore(false);
    setMoreError(undefined);
    client
      .search({
        query: q,
        translation,
        mode: s.mode,
        filters: filtersOf(s),
        sort: s.sort,
        limit: PAGE_SIZE,
        offset: 0,
        forceSearch: s.force || undefined,
      })
      .then(
        (resp) => {
          if (!alive) return;
          setData({ key, resp, hits: resp.hits });
          setLoading(false);
        },
        (e: unknown) => {
          if (!alive || isAbort(e)) return;
          setError(asError(e));
          setLoading(false);
        },
      );
    return () => {
      alive = false;
    };
  }, [client, key, attempt, layerKey]);

  const loadMore = useCallback(() => {
    if (!data || data.key !== key || loadingMore) return;
    const s = stateRef.current;
    setLoadingMore(true);
    setMoreError(undefined);
    const forKey = data.key;
    client
      .search({
        query: s.q.trim(),
        translation,
        mode: s.mode,
        filters: filtersOf(s),
        sort: s.sort,
        limit: PAGE_SIZE,
        offset: data.hits.length,
        forceSearch: s.force || undefined,
      })
      .then(
        (resp) => {
          setData((d) => {
            if (!d || d.key !== forKey) return d;
            const seen = new Set(d.hits.map((h) => h.key));
            return { ...d, hits: [...d.hits, ...resp.hits.filter((h) => !seen.has(h.key))], resp: { ...d.resp, total: resp.total } };
          });
          setLoadingMore(false);
        },
        (e: unknown) => {
          setLoadingMore(false);
          if (!isAbort(e)) setMoreError(asError(e));
        },
      );
  }, [client, data, key, loadingMore, translation]);

  return {
    resp: q ? data?.resp : undefined,
    hits: q && data ? data.hits : [],
    key: data?.key,
    loading,
    stale: Boolean(q && data && data.key !== key),
    error,
    loadingMore,
    moreError,
    loadMore,
    retry: () => setAttempt((n) => n + 1),
  };
}

export interface TopicState {
  detail?: TopicDetail;
  loading: boolean;
  notFound: boolean;
  error?: Error;
  retry: () => void;
}

export function useTopic(client: SearchClient, topic: string | undefined, translation: TranslationId): TopicState {
  const [st, setSt] = useState<{ id: string; detail?: TopicDetail; notFound?: boolean; error?: Error }>();
  const [attempt, setAttempt] = useState(0);
  const id = topic ? `${topic}|${translation}` : '';
  useEffect(() => {
    if (!topic) return;
    let alive = true;
    setSt(undefined);
    client.getTopic(topic, { limit: 100, translation }).then(
      (detail) => alive && setSt({ id, detail, notFound: !detail }),
      (e: unknown) => alive && setSt({ id, error: asError(e) }),
    );
    return () => {
      alive = false;
    };
  }, [client, topic, translation, id, attempt]);
  const cur = st?.id === id ? st : undefined;
  return {
    detail: cur?.detail,
    loading: Boolean(topic) && !cur,
    notFound: Boolean(cur?.notFound),
    error: cur?.error,
    retry: () => setAttempt((n) => n + 1),
  };
}

export function useFeaturedTopics(client: SearchClient): TopicSummary[] {
  const [list, setList] = useState<TopicSummary[]>([]);
  useEffect(() => {
    let alive = true;
    client.featuredTopics(12).then(
      (l) => alive && setList(l),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [client]);
  return list;
}

export function useRecentSearches() {
  const [recent, setRecent] = useState<string[]>(() => loadRecent());
  const add = useCallback((q: string) => {
    setRecent((l) => {
      const next = pushRecent(l, q);
      saveRecent(next);
      return next;
    });
  }, []);
  const remove = useCallback((q: string) => {
    setRecent((l) => {
      const next = removeRecent(l, q);
      saveRecent(next);
      return next;
    });
  }, []);
  const clear = useCallback(() => {
    setRecent([]);
    saveRecent([]);
  }, []);
  return { recent, add, remove, clear };
}
