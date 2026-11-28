/// <reference lib="webworker" />
/**
 * Search worker. Created by client.ts with
 *   new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
 * Loads data with the shared loaders (served from the service-worker cache when offline).
 */
import { loadTranslation } from '../lib/bible';
import { loadTopics } from '../lib/topics';
import { loadXrefs } from '../lib/xrefs';
import { loadSemantic } from './semantic';
import { createHost, type HostRequest } from './host';

const scope = self as unknown as DedicatedWorkerGlobalScope;

const host = createHost((msg) => scope.postMessage(msg), {
  translation: loadTranslation,
  topics: loadTopics,
  xrefs: loadXrefs,
  semantic: (onProgress) => loadSemantic({ onProgress }),
});

scope.addEventListener('message', (e: MessageEvent<HostRequest>) => host.handle(e.data));
