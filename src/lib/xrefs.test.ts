import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { TOTAL_VERSES } from './canon';
import { parseReference } from './refs';
import { loadXrefs, parseXrefs, type XrefIndex } from './xrefs';

const file = readFileSync(new URL('../../public/data/xrefs.bin', import.meta.url));
const exact = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
const xrefs: XrefIndex = parseXrefs(exact);

function ord(ref: string): number {
  const r = parseReference(ref);
  if (!r) throw new Error(`bad ref ${ref}`);
  return r.startOrd;
}

/** True when some cross reference of `from` starts at (or covers) `to`. */
function links(from: string, to: string): boolean {
  const t = ord(to);
  return xrefs.refs(ord(from)).some((r) => r.startOrd <= t && r.endOrd >= t);
}

describe('xrefs.bin', () => {
  it('has the expected header and size', () => {
    expect(String.fromCharCode(...file.subarray(0, 4))).toBe('XREF');
    expect(file.readUInt16LE(4)).toBe(1);
    expect(file.readUInt16LE(6)).toBe(12);
    expect(xrefs.verseCount).toBe(TOTAL_VERSES);
    expect(file.byteLength).toBeGreaterThan(900_000);
    expect(file.byteLength).toBeLessThan(1_700_000);
  });

  it('keeps every invariant', () => {
    let covered = 0;
    for (let o = 0; o < TOTAL_VERSES; o++) {
      const rs = xrefs.refs(o);
      expect(rs.length).toBe(xrefs.count(o));
      expect(rs.length).toBeLessThanOrEqual(12);
      if (rs.length) covered++;
      for (const r of rs) {
        expect(r.startOrd).toBeGreaterThanOrEqual(0);
        expect(r.endOrd).toBeGreaterThanOrEqual(r.startOrd);
        expect(r.endOrd).toBeLessThan(TOTAL_VERSES);
      }
    }
    expect(covered / TOTAL_VERSES).toBeGreaterThan(0.9);
    expect(xrefs.refs(-1)).toEqual([]);
    expect(xrefs.refs(TOTAL_VERSES)).toEqual([]);
    expect(xrefs.count(1.5)).toBe(0);
  });

  it('links the classic passages', () => {
    expect(links('Genesis 1:1', 'John 1:1')).toBe(true);
    expect(links('Genesis 1:1', 'Hebrews 11:3')).toBe(true);
    expect(links('John 3:16', 'Romans 5:8') || links('John 3:16', '1 John 4:9')).toBe(true);
    expect(links('Psalm 23:1', 'John 10:11')).toBe(true);
  });

  it('puts the best-voted reference first', () => {
    // Gen 1:1 -> John 1:1-3 is among the most voted cross references in the dataset
    const first = xrefs.refs(ord('Genesis 1:1')).slice(0, 3);
    expect(first.some((r) => r.startOrd === ord('John 1:1'))).toBe(true);
  });

  it('parses an unaligned copy', () => {
    const shifted = new Uint8Array(exact.byteLength + 1);
    shifted.set(new Uint8Array(exact), 1);
    const view = shifted.subarray(1);
    const copy = parseXrefs(view as unknown as ArrayBuffer);
    const o = ord('John 3:16');
    expect(copy.refs(o)).toEqual(xrefs.refs(o));
  });

  it('rejects corrupted buffers', () => {
    expect(() => parseXrefs(new ArrayBuffer(4))).toThrow();
    const badMagic = exact.slice(0);
    new Uint8Array(badMagic)[0] = 0x59;
    expect(() => parseXrefs(badMagic)).toThrow(/magic/);
    const badVersion = exact.slice(0);
    new DataView(badVersion).setUint16(4, 9, true);
    expect(() => parseXrefs(badVersion)).toThrow(/version/);
    expect(() => parseXrefs(exact.slice(0, exact.byteLength - 2))).toThrow(/length/);
    const badOffsets = exact.slice(0);
    new DataView(badOffsets).setUint32(16 + 4 * 100, 0xffffff, true);
    expect(() => parseXrefs(badOffsets)).toThrow(/offsets/);
    const badEntry = exact.slice(0);
    const n = new DataView(badEntry).getUint32(8, true);
    const entriesAt = 16 + 4 * (n + 1);
    new DataView(badEntry).setUint16(entriesAt, 2, true);
    new DataView(badEntry).setUint16(entriesAt + 2, 1, true);
    expect(() => parseXrefs(badEntry)).toThrow(/entry/);
  });
});

describe('loadXrefs', () => {
  it('fetches data/xrefs.bin, memoises, and retries after a failure', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(exact.slice(0), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      await expect(loadXrefs()).rejects.toThrow(/503/);
      const a = await loadXrefs();
      const b = await loadXrefs();
      expect(a).toBe(b);
      expect(a.count(ord('Genesis 1:1'))).toBe(xrefs.count(ord('Genesis 1:1')));
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/data\/xrefs\.bin$/);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
