/** Test helper: reads the real pack from public/data/semantic with node:fs. */
import { readFileSync } from 'node:fs';
import { SemanticModel, type SemanticMeta } from '../embed';

export const PACK_DIR = new URL('../../../../public/data/semantic/', import.meta.url);

export function toArrayBuffer(buf: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(buf.byteLength);
  new Uint8Array(out).set(buf);
  return out;
}

export function readPackFile(name: string): Uint8Array {
  return readFileSync(new URL(name, PACK_DIR));
}

export function readJson<T>(url: URL): T {
  return JSON.parse(readFileSync(url, 'utf8')) as T;
}

export interface Pack {
  meta: SemanticMeta;
  vocab: string[];
  tokens: ArrayBuffer;
  verses: ArrayBuffer;
}

export function readPack(): Pack {
  const meta = readJson<SemanticMeta>(new URL('meta.json', PACK_DIR));
  return {
    meta,
    vocab: readJson<string[]>(new URL(meta.files.vocab, PACK_DIR)),
    tokens: toArrayBuffer(readPackFile(meta.files.tokens)),
    verses: toArrayBuffer(readPackFile(meta.files.verses)),
  };
}

let model: SemanticModel | undefined;

/** The shipped model, built once per test file. */
export function loadPackModel(): SemanticModel {
  if (!model) {
    const pack = readPack();
    model = SemanticModel.fromBuffers(pack.meta, pack.vocab, pack.tokens, pack.verses);
  }
  return model;
}
