/**
 * Cross references from OpenBible.info (derived from the Treasury of Scripture Knowledge, CC-BY),
 * built by scripts/build-xrefs.py into /data/xrefs.bin (little-endian):
 *
 *   "XREF" | u16 version=1 | u16 maxPerVerse | u32 verseCount N | u32 entryCount M
 *   u32 offsets[N+1] | M × (u16 startOrd, u16 endOrd)
 *
 * The refs of verse ord i are entries[offsets[i] .. offsets[i+1]), best-voted first.
 * Works in the main thread, in web workers and in node tests (only uses fetch).
 */

export interface CrossRef {
  startOrd: number;
  endOrd: number;
}

export interface XrefIndex {
  verseCount: number;
  refs(ord: number): CrossRef[];
  count(ord: number): number;
}

const HEADER = 16;

function fail(msg: string): never {
  throw new Error(`Invalid xrefs data: ${msg}`);
}

/** Validate and wrap an xrefs.bin buffer. Pure; does not assume alignment. */
export function parseXrefs(buf: ArrayBuffer): XrefIndex {
  if (!(buf instanceof ArrayBuffer) && !ArrayBuffer.isView(buf)) fail('not a buffer');
  const view = ArrayBuffer.isView(buf)
    ? new DataView((buf as ArrayBufferView).buffer, (buf as ArrayBufferView).byteOffset, (buf as ArrayBufferView).byteLength)
    : new DataView(buf);
  if (view.byteLength < HEADER) fail('too short');
  const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  if (magic !== 'XREF') fail('bad magic');
  const version = view.getUint16(4, true);
  if (version !== 1) fail(`unsupported version ${version}`);
  const n = view.getUint32(8, true);
  const m = view.getUint32(12, true);
  const entriesAt = HEADER + 4 * (n + 1);
  if (view.byteLength !== entriesAt + 4 * m) fail('length does not match header');

  const offsets = new Uint32Array(n + 1);
  for (let i = 0; i <= n; i++) offsets[i] = view.getUint32(HEADER + 4 * i, true);
  if (offsets[0] !== 0 || offsets[n] !== m) fail('offsets do not span the entries');
  for (let i = 0; i < n; i++) if (offsets[i + 1] < offsets[i]) fail('offsets not monotonic');

  const entries = new Uint16Array(2 * m);
  for (let j = 0; j < 2 * m; j++) entries[j] = view.getUint16(entriesAt + 2 * j, true);
  for (let j = 0; j < m; j++) {
    const s = entries[2 * j];
    const e = entries[2 * j + 1];
    if (e < s || e >= n) fail(`entry ${j} out of range`);
  }

  const inRange = (ord: number) => Number.isInteger(ord) && ord >= 0 && ord < n;
  return {
    verseCount: n,
    count(ord) {
      return inRange(ord) ? offsets[ord + 1] - offsets[ord] : 0;
    },
    refs(ord) {
      if (!inRange(ord)) return [];
      const out: CrossRef[] = [];
      for (let j = offsets[ord]; j < offsets[ord + 1]; j++) {
        out.push({ startOrd: entries[2 * j], endOrd: entries[2 * j + 1] });
      }
      return out;
    },
  };
}

let memo: Promise<XrefIndex> | undefined;

function dataUrl(): string {
  const base = (import.meta.env?.BASE_URL as string | undefined) ?? '/';
  return `${base}data/xrefs.bin`;
}

/** Fetch (and memoise) the cross-reference index. The memo is cleared when loading fails. */
export function loadXrefs(): Promise<XrefIndex> {
  if (!memo) {
    memo = fetch(dataUrl())
      .then((r) => {
        if (!r.ok) throw new Error(`Could not load cross references (${r.status})`);
        return r.arrayBuffer();
      })
      .then(parseXrefs)
      .catch((err: unknown) => {
        memo = undefined;
        throw err;
      });
  }
  return memo;
}
