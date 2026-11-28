/**
 * Topical index ("find verses on any topic"), built from the OpenBible.info Topical Bible (CC-BY)
 * by scripts/build-topics.py into /data/topics.json:
 *
 *   { version: 1, source, license, url, names: string[], refs: number[][] }
 *
 * refs[i] is a flat list of triples [startOrd, endOrd, score, ...] (global BSB verse ordinals,
 * inclusive), sorted by score descending then startOrd. names are sorted alphabetically.
 *
 * Works in the main thread, in web workers and in node tests (only uses fetch).
 */

export interface TopicPassage {
  startOrd: number;
  endOrd: number;
  score: number;
}

export interface TopicsIndex {
  names: string[];
  count: number;
  /** Passages of topic i, best first. */
  passages(i: number): TopicPassage[];
  /** Number of passages of topic i (0 when i is out of range). */
  size(i: number): number;
  /** Index of the topic whose normalised name equals normalizeTopicName(name), or -1. */
  find(name: string): number;
  meta: { source: string; license: string; url: string };
}

const MAX_ORD = 31101;

/** lower-case, hyphen/underscore → space, collapse whitespace, trim, strip surrounding punctuation. */
export function normalizeTopicName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[-_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[^\p{L}\p{N}_]+|[^\p{L}\p{N}_]+$/gu, '');
}

function fail(msg: string): never {
  throw new Error(`Invalid topics data: ${msg}`);
}

/** Validate and wrap the parsed topics.json. Pure. */
export function parseTopics(json: unknown): TopicsIndex {
  if (!json || typeof json !== 'object') fail('not an object');
  const o = json as Record<string, unknown>;
  if (o.version !== 1) fail(`unsupported version ${String(o.version)}`);
  const names = o.names;
  const refs = o.refs;
  if (!Array.isArray(names) || !Array.isArray(refs)) fail('names/refs must be arrays');
  if (names.length !== refs.length) fail('names and refs differ in length');
  for (let i = 0; i < names.length; i++) {
    if (typeof names[i] !== 'string') fail(`name ${i} is not a string`);
    const r = refs[i] as unknown;
    if (!Array.isArray(r) || r.length % 3 !== 0) fail(`refs ${i} is not a list of triples`);
  }
  const nameList = names as string[];
  const refList = refs as number[][];

  const byName = new Map<string, number>();
  nameList.forEach((n, i) => {
    const k = normalizeTopicName(n);
    if (!byName.has(k)) byName.set(k, i);
  });

  const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
  const meta = {
    source: str(o.source, 'OpenBible.info Topical Bible'),
    license: str(o.license, 'CC-BY'),
    url: str(o.url, 'https://www.openbible.info/topics/'),
  };

  return {
    names: nameList,
    count: nameList.length,
    meta,
    size(i) {
      const r = refList[i];
      return r ? r.length / 3 : 0;
    },
    passages(i) {
      const r = refList[i];
      if (!r) return [];
      const out: TopicPassage[] = [];
      for (let j = 0; j < r.length; j += 3) {
        const startOrd = r[j];
        const endOrd = r[j + 1];
        if (
          !Number.isInteger(startOrd) ||
          !Number.isInteger(endOrd) ||
          startOrd < 0 ||
          endOrd < startOrd ||
          endOrd > MAX_ORD
        ) {
          continue;
        }
        out.push({ startOrd, endOrd, score: r[j + 2] });
      }
      return out;
    },
    find(name) {
      return byName.get(normalizeTopicName(name)) ?? -1;
    },
  };
}

let memo: Promise<TopicsIndex> | undefined;

function dataUrl(): string {
  const base = (import.meta.env?.BASE_URL as string | undefined) ?? '/';
  return `${base}data/topics.json`;
}

/** Fetch (and memoise) the topical index. The memo is cleared when loading fails. */
export function loadTopics(): Promise<TopicsIndex> {
  if (!memo) {
    memo = fetch(dataUrl())
      .then((r) => {
        if (!r.ok) throw new Error(`Could not load topics (${r.status})`);
        return r.json() as Promise<unknown>;
      })
      .then(parseTopics)
      .catch((err: unknown) => {
        memo = undefined;
        throw err;
      });
  }
  return memo;
}
