/**
 * Main-thread client for the search worker: a typed promise API.
 *
 *   const search = getSearchClient();
 *   const off = search.onStatus((s) => …);           // called at once with the current status
 *   const res = await search.search({ query: 'anxiety' });   // a newer search rejects older ones with AbortError
 *
 * Errors from the worker arrive as rejected promises with the worker's message.
 */
import type { TranslationId } from '../lib/bible';
import type { HostRequest, HostResponse } from './host';
import type {
  EngineStats,
  EngineStatus,
  RelatedVerse,
  SearchRequest,
  SearchResponse,
  Suggestion,
  TopicDetail,
  TopicSummary,
} from './types';

/** The part of Worker the client uses (so tests can pass a fake). */
export interface WorkerLike {
  postMessage(msg: HostRequest): void;
  addEventListener(type: 'message', cb: (e: { data: HostResponse }) => void): void;
  addEventListener(type: 'error', cb: (e: { message?: string }) => void): void;
  terminate?(): void;
}

export interface SearchClient {
  /** Run a search. A newer call supersedes older pending ones, which reject with an AbortError. */
  search(req: SearchRequest, opts?: { signal?: AbortSignal }): Promise<SearchResponse>;
  /** Autocomplete: references, books, topics and corpus words. */
  suggest(prefix: string, opts?: { limit?: number; translation?: TranslationId }): Promise<Suggestion[]>;
  /** Cross references and nearest verses by meaning for a verse ordinal. */
  related(ord: number, opts?: { limit?: number; translation?: TranslationId }): Promise<RelatedVerse[]>;
  /** A topic by name or id with its passages (text in the given translation); undefined when unknown. */
  getTopic(nameOrId: string | number, opts?: { limit?: number; translation?: TranslationId }): Promise<TopicDetail | undefined>;
  featuredTopics(limit?: number): Promise<TopicSummary[]>;
  stats(translation?: TranslationId): Promise<EngineStats>;
  /** Build a translation's index (and start loading the other layers) ahead of time. */
  warm(translation?: TranslationId): Promise<void>;
  /** Turn the ~9 MB semantic layer on (default; loads in the background) or off. */
  setSemanticEnabled(enabled: boolean): void;
  readonly status: EngineStatus;
  /** Subscribe to status changes; the callback runs immediately with the current status. */
  onStatus(cb: (status: EngineStatus) => void): () => void;
  /** Stop the worker and reject everything pending. */
  dispose(): void;
}

/** A request without its id (distributive over the union). */
type CallMessage = Extract<HostRequest, { id: number }> extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never;

function abortError(message = 'Search superseded'): Error {
  return typeof DOMException !== 'undefined'
    ? (new DOMException(message, 'AbortError') as unknown as Error)
    : Object.assign(new Error(message), { name: 'AbortError' });
}

export function createSearchClient(worker: WorkerLike): SearchClient {
  let nextId = 1;
  let status: EngineStatus = {
    lexical: 'idle',
    topics: 'idle',
    semantic: 'idle',
    xrefs: 'idle',
    translations: [],
    semanticEnabled: true,
  };
  const listeners = new Set<(s: EngineStatus) => void>();
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  let currentSearch: number | undefined;
  let disposed = false;

  worker.addEventListener('message', (e: { data: HostResponse }) => {
    const msg = e.data;
    if (msg.type === 'status') {
      status = msg.status;
      for (const l of listeners) l(status);
      return;
    }
    const p = pending.get(msg.id);
    if (!p) return; // stale (superseded or aborted)
    pending.delete(msg.id);
    if (currentSearch === msg.id) currentSearch = undefined;
    if (msg.type === 'result') p.resolve(msg.result);
    else p.reject(msg.aborted ? abortError(msg.message) : new Error(msg.message));
  });
  worker.addEventListener('error', (e: { message?: string }) => {
    const err = new Error(`Search worker failed${e.message ? `: ${e.message}` : ''}`);
    status = { ...status, lexical: status.lexical === 'ready' ? 'ready' : 'error', error: err.message };
    for (const l of listeners) l(status);
    for (const p of pending.values()) p.reject(err);
    pending.clear();
  });

  function call<T>(msg: CallMessage, id = nextId++): Promise<T> {
    if (disposed) return Promise.reject(new Error('Search client disposed'));
    return new Promise<T>((resolve, reject) => {
      pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      worker.postMessage({ ...msg, id } as HostRequest);
    });
  }

  function cancel(id: number, reason?: Error) {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    worker.postMessage({ type: 'cancel', id });
    p.reject(reason ?? abortError());
  }

  const client: SearchClient = {
    get status() {
      return status;
    },
    search(req, opts = {}) {
      if (currentSearch !== undefined) cancel(currentSearch);
      if (opts.signal?.aborted) return Promise.reject(abortError('Search aborted'));
      const id = nextId++;
      currentSearch = id;
      const p = call<SearchResponse>({ type: 'search', req }, id);
      opts.signal?.addEventListener('abort', () => cancel(id, abortError('Search aborted')), { once: true });
      return p;
    },
    suggest(prefix, opts = {}) {
      return call<Suggestion[]>({ type: 'suggest', prefix, limit: opts.limit, translation: opts.translation });
    },
    related(ord, opts = {}) {
      return call<RelatedVerse[]>({ type: 'related', ord, limit: opts.limit, translation: opts.translation });
    },
    async getTopic(nameOrId, opts = {}) {
      const r = await call<TopicDetail | null>({ type: 'getTopic', nameOrId, limit: opts.limit, translation: opts.translation });
      return r ?? undefined;
    },
    featuredTopics(limit) {
      return call<TopicSummary[]>({ type: 'featuredTopics', limit });
    },
    stats(translation) {
      return call<EngineStats>({ type: 'stats', translation });
    },
    async warm(translation) {
      await call<null>({ type: 'warm', translation });
    },
    setSemanticEnabled(enabled) {
      worker.postMessage({ type: 'setSemanticEnabled', enabled });
    },
    onStatus(cb) {
      listeners.add(cb);
      cb(status);
      return () => {
        listeners.delete(cb);
      };
    },
    dispose() {
      disposed = true;
      const err = new Error('Search client disposed');
      for (const p of pending.values()) p.reject(err);
      pending.clear();
      worker.terminate?.();
      if (singleton === client) singleton = undefined;
    },
  };
  return client;
}

let singleton: SearchClient | undefined;

/** The app-wide client (lazy singleton; the worker starts on first use). */
export function getSearchClient(): SearchClient {
  if (!singleton) {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'selah-search' });
    singleton = createSearchClient(worker as unknown as WorkerLike);
  }
  return singleton;
}
