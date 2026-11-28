/** Test helper: reads the real data packs from public/data with node:fs. */
import { existsSync, readFileSync } from 'node:fs';
import type { TranslationData, TranslationId } from '../../lib/bible';
import { parseTopics, type TopicsIndex } from '../../lib/topics';
import { parseXrefs, type XrefIndex } from '../../lib/xrefs';
import { loadPackModel } from '../semantic/__fixtures__/load-pack';
import type { SemanticModel } from '../semantic/embed';

const DATA = new URL('../../../public/data/', import.meta.url);

export function hasTranslation(id: TranslationId): boolean {
  return existsSync(new URL(`bible/${id}.json`, DATA));
}

export function readTranslation(id: TranslationId): TranslationData {
  return JSON.parse(readFileSync(new URL(`bible/${id}.json`, DATA), 'utf8')) as TranslationData;
}

let topics: TopicsIndex | undefined;
export function readTopics(): TopicsIndex {
  return (topics ??= parseTopics(JSON.parse(readFileSync(new URL('topics.json', DATA), 'utf8'))));
}

let xrefs: XrefIndex | undefined;
export function readXrefs(): XrefIndex {
  const buf = readFileSync(new URL('xrefs.bin', DATA));
  return (xrefs ??= parseXrefs(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer));
}

export function readSemantic(): SemanticModel {
  return loadPackModel();
}
