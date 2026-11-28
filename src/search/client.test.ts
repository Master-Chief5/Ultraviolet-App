/** Client ↔ host round trip in-process (a fake Worker wired to the real host and real data). */
import { describe, expect, it } from 'vitest';
import type { TranslationId } from '../lib/bible';
import { createSearchClient, type WorkerLike } from './client';
import { createHost, type HostLoaders, type HostRequest, type HostResponse } from './host';
import type { EngineStatus } from './types';
import { hasTranslation, readSemantic, readTopics, readTranslation, readXrefs } from './__fixtures__/data';

function wire(loaders: HostLoaders): { worker: WorkerLike; sent: HostRequest[] } {
  const listeners: Array<(e: { data: HostResponse }) => void> = [];
  const sent: HostRequest[] = [];
  const host = createHost((msg) => setTimeout(() => listeners.forEach((l) => l({ data: structuredClone(msg) })), 0), loaders);
  const worker: WorkerLike = {
    postMessage(msg) {
      sent.push(msg);
      setTimeout(() => host.handle(structuredClone(msg)), 0);
    },
    addEventListener(type: 'message' | 'error', cb: (e: never) => void) {
      if (type === 'message') listeners.push(cb as (e: { data: HostResponse }) => void);
    },
  };
  return { worker, sent };
}

const translationCalls: TranslationId[] = [];
const loaders: HostLoaders = {
  translation: async (id) => {
    translationCalls.push(id);
    if (!hasTranslation(id)) throw new Error(`Could not load ${id.toUpperCase()} (404)`);
    return readTranslation(id);
  },
  topics: async () => readTopics(),
  xrefs: async () => readXrefs(),
  semantic: async (onProgress) => {
    await new Promise((r) => setTimeout(r, 20));
    onProgress(9, 9);
    return readSemantic();
  },
};

const until = (c: ReturnType<typeof createSearchClient>, pred: (s: EngineStatus) => boolean) =>
  new Promise<EngineStatus>((resolve) => {
    const off = c.onStatus((s) => {
      if (pred(s)) {
        queueMicrotask(() => off());
        resolve(s);
      }
    });
  });

describe('search client + host', () => {
  it('searches, supersedes stale searches, reports status and loads layers', async () => {
    const { worker } = wire(loaders);
    const c = createSearchClient(worker);
    const seen: string[] = [];
    c.onStatus((s) => seen.push(s.lexical));
    const first = c.search({ query: 'love' });
    const second = c.search({ query: 'anxiety', limit: 5 });
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    const res = await second;
    expect(res.query).toBe('anxiety');
    expect(res.hits).toHaveLength(5);
    expect(res.layers.topics).toBe(true);
    expect(seen).toContain('loading');
    expect(seen).toContain('ready');

    const ready = await until(c, (s) => s.semantic === 'ready' && s.xrefs === 'ready');
    expect(ready.translations).toEqual(['bsb']);
    const again = await c.search({ query: 'anxiety', limit: 5 });
    expect(again.layers.meaning).toBe(true);

    const ctl = new AbortController();
    const aborted = c.search({ query: 'peace' }, { signal: ctl.signal });
    ctl.abort();
    await expect(aborted).rejects.toMatchObject({ name: 'AbortError' });

    expect((await c.suggest('anx')).some((s) => s.value === 'anxiety')).toBe(true);
    expect((await c.related(26136)).length).toBeGreaterThan(0); // John 3:16
    expect((await c.getTopic('hope'))?.name).toBe('hope');
    expect(await c.getTopic('zzzz qqqq xxxx')).toBeUndefined();
    expect(await c.featuredTopics(5)).toHaveLength(5);

    c.setSemanticEnabled(false);
    await until(c, (s) => !s.semanticEnabled);
    expect((await c.search({ query: 'anxiety' })).layers.meaning).toBe(false);
    c.setSemanticEnabled(true);
    await until(c, (s) => s.semanticEnabled && s.semantic === 'ready');
    c.dispose();
    await expect(c.search({ query: 'x' })).rejects.toThrow(/disposed/);
  });

  it('propagates load errors as rejected promises and keeps at most two indexes', async () => {
    const failing: HostLoaders = { ...loaders, translation: async () => Promise.reject(new Error('Could not load WEB (404)')) };
    const c = createSearchClient(wire(failing).worker);
    await expect(c.search({ query: 'love', translation: 'web' })).rejects.toThrow('Could not load WEB (404)');
    expect(c.status.lexical).toBe('error');
    c.dispose();

    const ids: TranslationId[] = ['bsb', 'kjv', 'web'].filter((t) => hasTranslation(t as TranslationId)) as TranslationId[];
    if (ids.length < 3) return;
    const c2 = createSearchClient(wire(loaders).worker);
    for (const t of ids) await c2.warm(t);
    expect(c2.status.translations).toEqual(['kjv', 'web']);
    c2.dispose();
  });
});
