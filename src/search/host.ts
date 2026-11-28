/**
 * The worker side of the search service, independent of the Worker global so it can be tested in
 * node: keeps one engine per translation (built lazily, at most MAX_INDEXES in memory), loads the
 * topics, cross-reference and semantic layers in the background, reports status, and answers
 * requests. src/search/worker.ts wires it to `self`.
 */
import type { TranslationData, TranslationId } from '../lib/bible';
import type { TopicsIndex } from '../lib/topics';
import type { XrefIndex } from '../lib/xrefs';
import type { SemanticModel } from './semantic/embed';
import { createEngine, type SearchEngine } from './engine';
import type { EngineStatus, SearchRequest } from './types';

/** Most translation indexes kept in memory. */
export const MAX_INDEXES = 2;

/** Messages from the client to the worker. */
export type HostRequest =
  | { id: number; type: 'search'; req: SearchRequest }
  | { id: number; type: 'suggest'; prefix: string; limit?: number; translation?: TranslationId }
  | { id: number; type: 'related'; ord: number; limit?: number; translation?: TranslationId }
  | { id: number; type: 'getTopic'; nameOrId: string | number; limit?: number; translation?: TranslationId }
  | { id: number; type: 'featuredTopics'; limit?: number; translation?: TranslationId }
  | { id: number; type: 'warm'; translation?: TranslationId }
  | { id: number; type: 'stats'; translation?: TranslationId }
  | { type: 'cancel'; id: number }
  | { type: 'setSemanticEnabled'; enabled: boolean };

/** Messages from the worker to the client. */
export type HostResponse =
  | { type: 'result'; id: number; result: unknown }
  | { type: 'error'; id: number; message: string; aborted?: boolean }
  | { type: 'status'; status: EngineStatus };

export interface HostLoaders {
  translation(id: TranslationId): Promise<TranslationData>;
  topics(): Promise<TopicsIndex>;
  xrefs(): Promise<XrefIndex>;
  semantic(onProgress: (loaded: number, total: number) => void): Promise<SemanticModel>;
}

class Aborted extends Error {}

export interface Host {
  handle(msg: HostRequest): void;
  readonly status: EngineStatus;
}

export function createHost(post: (msg: HostResponse) => void, loaders: HostLoaders): Host {
  const status: EngineStatus = {
    lexical: 'idle',
    topics: 'idle',
    semantic: 'idle',
    xrefs: 'idle',
    translations: [],
    semanticEnabled: true,
  };
  const engines = new Map<TranslationId, Promise<SearchEngine>>();
  const built = new Map<TranslationId, SearchEngine>();
  const shared: { topics?: TopicsIndex; xrefs?: XrefIndex; semantic?: SemanticModel } = {};
  let topicsP: Promise<unknown> | undefined;
  let latestSearch = -1;
  const cancelled = new Set<number>();
  let lastProgressPost = 0;

  const emit = () => post({ type: 'status', status: { ...status, translations: [...status.translations] } });
  const fail = (layer: 'lexical' | 'topics' | 'semantic' | 'xrefs', err: unknown) => {
    status[layer] = 'error';
    status.error = err instanceof Error ? err.message : String(err);
    emit();
  };
  const attachAll = () => {
    for (const e of built.values()) e.attach({ ...shared, semantic: status.semanticEnabled ? shared.semantic : null });
  };

  function engineFor(id: TranslationId): Promise<SearchEngine> {
    let p = engines.get(id);
    if (p) {
      // most recently used last
      engines.delete(id);
      engines.set(id, p);
      return p;
    }
    status.lexical = 'loading';
    emit();
    p = loaders
      .translation(id)
      .then((data) => {
        const e = createEngine({ translation: data, ...shared, semantic: status.semanticEnabled ? shared.semantic : undefined });
        built.set(id, e);
        while (engines.size > MAX_INDEXES) {
          const oldest = engines.keys().next().value as TranslationId;
          engines.delete(oldest);
          built.delete(oldest);
        }
        status.translations = [...built.keys()];
        status.lexical = 'ready';
        if (status.error && status.topics !== 'error' && status.semantic !== 'error' && status.xrefs !== 'error') delete status.error;
        emit();
        startLayers();
        return e;
      })
      .catch((err: unknown) => {
        engines.delete(id);
        // other translations may still be usable
        status.lexical = built.size ? 'ready' : 'error';
        status.error = err instanceof Error ? err.message : String(err);
        emit();
        throw err instanceof Error ? err : new Error(String(err));
      });
    engines.set(id, p);
    return p;
  }

  function startLayers(): void {
    if (status.topics === 'idle' || status.topics === 'error') {
      status.topics = 'loading';
      emit();
      topicsP = loaders
        .topics()
        .then((t) => {
          shared.topics = t;
          attachAll();
          status.topics = 'ready';
          emit();
        })
        .catch((err: unknown) => fail('topics', err));
    }
    if (status.xrefs === 'idle' || status.xrefs === 'error') {
      status.xrefs = 'loading';
      emit();
      loaders
        .xrefs()
        .then((x) => {
          shared.xrefs = x;
          attachAll();
          status.xrefs = 'ready';
          emit();
        })
        .catch((err: unknown) => fail('xrefs', err));
    }
    startSemantic();
  }

  function startSemantic(): void {
    if (!status.semanticEnabled || shared.semantic || status.semantic === 'loading') return;
    status.semantic = 'loading';
    status.progress = 0;
    emit();
    loaders
      .semantic((loaded, total) => {
        status.progress = total > 0 ? Math.min(1, loaded / total) : 0;
        const t = Date.now();
        if (t - lastProgressPost > 100) {
          lastProgressPost = t;
          emit();
        }
      })
      .then((m) => {
        shared.semantic = m;
        delete status.progress;
        status.semantic = status.semanticEnabled ? 'ready' : 'idle';
        attachAll();
        emit();
      })
      .catch((err: unknown) => {
        delete status.progress;
        fail('semantic', err);
      });
  }

  async function run(msg: Exclude<HostRequest, { type: 'cancel' } | { type: 'setSemanticEnabled' }>): Promise<unknown> {
    const tr = (msg.type === 'search' ? msg.req.translation : msg.translation) ?? 'bsb';
    const engine = await engineFor(tr);
    switch (msg.type) {
      case 'search': {
        // let a just-started topics download finish: it is small and makes results much better
        if (status.topics === 'loading' && topicsP) await topicsP;
        if (msg.id !== latestSearch || cancelled.has(msg.id)) throw new Aborted('Search superseded');
        return engine.search(msg.req);
      }
      case 'suggest':
        if (status.topics === 'loading' && topicsP) await topicsP;
        return engine.suggest(msg.prefix, msg.limit);
      case 'related':
        return engine.related(msg.ord, msg.limit);
      case 'getTopic':
        if (status.topics === 'loading' && topicsP) await topicsP;
        if (!shared.topics) throw new Error('Topics are not available');
        return engine.getTopic(msg.nameOrId, msg.limit) ?? null;
      case 'featuredTopics':
        if (status.topics === 'loading' && topicsP) await topicsP;
        if (!shared.topics) throw new Error('Topics are not available');
        return engine.featuredTopics(msg.limit);
      case 'warm':
        return null;
      case 'stats':
        return engine.stats();
    }
  }

  return {
    get status() {
      return status;
    },
    handle(msg) {
      if (msg.type === 'cancel') {
        cancelled.add(msg.id);
        return;
      }
      if (msg.type === 'setSemanticEnabled') {
        status.semanticEnabled = msg.enabled;
        if (!msg.enabled) {
          if (status.semantic === 'ready') status.semantic = 'idle';
          attachAll();
          emit();
        } else if (shared.semantic) {
          status.semantic = 'ready';
          attachAll();
          emit();
        } else if (built.size) {
          startSemantic();
        } else emit();
        return;
      }
      if (msg.type === 'search') latestSearch = msg.id;
      run(msg)
        .then((result) => post({ type: 'result', id: msg.id, result }))
        .catch((err: unknown) =>
          post({
            type: 'error',
            id: msg.id,
            message: err instanceof Error ? err.message : String(err),
            aborted: err instanceof Aborted || undefined,
          }),
        )
        .finally(() => cancelled.delete(msg.id));
    },
  };
}
