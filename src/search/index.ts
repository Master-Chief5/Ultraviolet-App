/**
 * Selah search — public surface.
 *
 * UI code normally needs only `getSearchClient()` and the types. The pure engine is exported for
 * tests and tools.
 */
export * from './types';
export { getSearchClient, createSearchClient } from './client';
export type { SearchClient, WorkerLike } from './client';
export { createEngine, topicMatcherFor, refLabel } from './engine';
export type { SearchEngine, EngineData, EngineLayers } from './engine';
export { parseQuery, resolveScope } from './query';
export type { ParsedQuery, QueryAtom, QueryWord } from './query';
export { stem, tokenize, normalizeText, titleCase, STOP_WORDS } from './text';
export type { Token } from './text';
export { EXPANSIONS } from './expansions';
export { createHost, MAX_INDEXES } from './host';
export type { HostRequest, HostResponse, HostLoaders } from './host';
