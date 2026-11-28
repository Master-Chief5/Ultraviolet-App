/**
 * Semantic ("search by meaning") pack: loader + public API.
 *
 *   const model = await loadSemantic();
 *   const q = model.embed('anxiety and worry');          // Float32Array | null
 *   const hits = q ? model.topVerses(q, 20) : [];        // [{ ord, score }]
 *
 * Only uses fetch, so it works in the main thread and in workers.
 */
import { SemanticModel, type SemanticMeta } from './embed';

export { SemanticModel, topK, dotRows } from './embed';
export type { SemanticMeta, VerseHit, RowHit } from './embed';
export { WordPieceTokenizer } from './tokenizer';
export type { WordPieceOptions } from './tokenizer';

/** Approximate download size of the pack in bytes (meta + vocab + tokens + verses), for UI messaging. */
export const SEMANTIC_BYTES = 9_253_000;

export interface LoadSemanticOptions {
  /** Called as the files arrive; `total` is the uncompressed size of the pack. Only the call that starts the download reports progress. */
  onProgress?: (loaded: number, total: number) => void;
}

let cache: Promise<SemanticModel> | undefined;
let loaded: SemanticModel | undefined;

function packUrl(): string {
  const base = (import.meta.env?.BASE_URL as string | undefined) ?? '/';
  return `${base}data/semantic/`;
}

async function fetchOk(url: string): Promise<Response> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
  return res;
}

async function fetchBytes(url: string, tick?: (bytes: number) => void): Promise<ArrayBuffer> {
  const res = await fetchOk(url);
  const reader = tick ? res.body?.getReader() : undefined;
  if (!reader) {
    const buf = await res.arrayBuffer();
    tick?.(buf.byteLength);
    return buf;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
    tick?.(value.byteLength);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out.buffer;
}

async function fetchPack(
  onProgress?: (loaded: number, total: number) => void,
): Promise<SemanticModel> {
  const base = packUrl();
  const meta = (await (await fetchOk(`${base}meta.json`)).json()) as SemanticMeta;
  const total = meta.bytes
    ? meta.bytes.vocab + meta.bytes.tokens + meta.bytes.verses
    : SEMANTIC_BYTES;
  let done = 0;
  const tick = onProgress
    ? (bytes: number) => {
        done += bytes;
        onProgress(Math.min(done, total), total);
      }
    : undefined;
  const [vocab, tokens, verses] = await Promise.all([
    fetchBytes(base + meta.files.vocab, tick),
    fetchBytes(base + meta.files.tokens, tick),
    fetchBytes(base + meta.files.verses, tick),
  ]);
  const words = JSON.parse(new TextDecoder().decode(vocab)) as string[];
  return SemanticModel.fromBuffers(meta, words, tokens, verses);
}

/**
 * Download (once) and build the semantic model: ~9 MB, served from the service-worker cache when
 * offline. Concurrent and later calls share the same promise; a failed load can be retried.
 */
export function loadSemantic(opts: LoadSemanticOptions = {}): Promise<SemanticModel> {
  if (!cache) {
    cache = fetchPack(opts.onProgress)
      .then((model) => {
        loaded = model;
        return model;
      })
      .catch((err) => {
        cache = undefined;
        throw err;
      });
  }
  return cache;
}

/** Synchronous access to the model once `loadSemantic()` has resolved (undefined until then). */
export function getLoadedSemantic(): SemanticModel | undefined {
  return loaded;
}
