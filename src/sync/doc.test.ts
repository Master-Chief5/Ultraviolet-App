import { describe, expect, it } from 'vitest';
import type { DailyEntry } from '@/store/daily';
import type { JournalEntry } from '@/store/journal';
import type { SavedVerse } from '@/store/saved';
import { defaultSettings } from '@/store/settings';
import { compactDoc, emptyDoc, mergeDocs, normalizeDoc, stable, syncedSettings, visibleProgress, type SyncDoc } from './doc';

// ───────────── generated documents (small pools so ids, days and timestamps collide) ─────────────

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const T = (n: number) => new Date(Date.UTC(2026, 10, 1) + n * 3_600_000).toISOString();

function genDoc(seed: number): SyncDoc {
  const r = rng(seed);
  const pick = <X,>(xs: X[]) => xs[Math.floor(r() * xs.length)];
  const int = (n: number) => Math.floor(r() * n);
  const d = emptyDoc();
  const chapters = ['GEN.1', 'GEN.2', 'PSA.23', 'JHN.3', 'ROM.8'];
  if (r() < 0.8) {
    d.settings = { data: { ...syncedSettings(defaultSettings()), name: pick(['', 'Ann', 'Ben']), readingLength: pick(['short', 'any', 'long'] as const), since: T(int(5)), seed: 1 }, updatedAt: pick(['', T(int(20))]) };
  }
  for (const k of chapters) {
    if (r() < 0.5) {
      const a = int(30);
      d.progress.read[k] = { first: T(a), last: T(a + int(10)), count: 1 + int(3) };
    }
    if (r() < 0.25) d.progress.unread[k] = T(int(40));
  }
  for (let i = int(6); i > 0; i--) {
    const day = `2026-11-0${1 + int(3)}`;
    d.progress.log.push({ key: pick(chapters), day, at: `${day}T0${int(9)}:00:00.000Z`, source: pick(['daily', 'reader'] as const) });
  }
  for (const day of ['2026-11-01', '2026-11-02', '2026-11-03']) {
    if (r() < 0.6) {
      const e: DailyEntry = { key: pick(chapters), scope: 'whole', drawnAt: T(int(10)), rerolls: int(3), passed: chapters.slice(0, int(3)) };
      if (r() < 0.4) e.completedAt = T(10 + int(5));
      if (r() < 0.5) {
        // Newer entries remember their length and the chapter drawn for each length that day.
        e.length = pick(['short', 'any', 'long'] as const);
        e.drawn = { [e.length]: e.key, ...(r() < 0.5 ? { [pick(['short', 'long'] as const)]: pick(chapters) } : {}) };
        if (r() < 0.6) e.lengthAt = T(int(12));
      }
      d.daily.days[day] = e;
    }
  }
  for (const id of ['j1', 'j2', 'j3', 'j4']) {
    if (r() < 0.6) {
      const c = int(10);
      const e: JournalEntry = { id, kind: 'reflection', createdAt: T(c), updatedAt: T(c + int(6)), day: '2026-11-01', title: pick(['', 'A', 'B']), body: pick(['x', 'y', 'z']), tags: [], via: 'typed', pinned: false, daily: false };
      d.journal.entries.push(e);
    }
    if (r() < 0.3) d.journal.deleted[id] = T(int(20));
  }
  for (const id of ['s1', 's2', 's3']) {
    if (r() < 0.6) {
      const v: SavedVerse = { id, startOrd: 10, endOrd: 10, createdAt: T(int(8)), color: pick(['gold', 'rose'] as const) };
      if (r() < 0.5) v.updatedAt = T(8 + int(8));
      d.saved.verses.push(v);
    }
    if (r() < 0.3) d.saved.deleted[id] = T(int(20));
  }
  return d;
}

const eq = (a: SyncDoc, b: SyncDoc) => expect(stable(a)).toBe(stable(b));

describe('mergeDocs properties (generated)', () => {
  it('is commutative, associative and idempotent', () => {
    for (let i = 0; i < 300; i++) {
      const a = genDoc(i * 3 + 1);
      const b = genDoc(i * 3 + 2);
      const c = genDoc(i * 3 + 3);
      eq(mergeDocs(a, b), mergeDocs(b, a));
      eq(mergeDocs(mergeDocs(a, b), c), mergeDocs(a, mergeDocs(b, c)));
      eq(mergeDocs(a, a), normalizeDoc(a));
      const m = mergeDocs(a, b);
      eq(mergeDocs(m, m), m);
      eq(mergeDocs(m, a), m);
    }
  });
});

// ───────────── rules ─────────────

const entry = (id: string, createdAt: string, updatedAt: string, body = 'x'): JournalEntry => ({
  id, kind: 'reflection', createdAt, updatedAt, day: '2026-11-01', title: '', body, tags: [], via: 'typed', pinned: false, daily: false,
});
const doc = (f: (d: SyncDoc) => void): SyncDoc => {
  const d = emptyDoc();
  f(d);
  return d;
};

describe('journal & saved', () => {
  it('keeps the newest copy per id and orders newest first', () => {
    const a = doc((d) => d.journal.entries.push(entry('1', T(1), T(5), 'new'), entry('2', T(2), T(2))));
    const b = doc((d) => d.journal.entries.push(entry('1', T(1), T(3), 'old')));
    const m = mergeDocs(a, b);
    expect(m.journal.entries.map((e) => [e.id, e.body])).toEqual([['2', 'x'], ['1', 'new']]);
  });

  it('a newer tombstone removes the entry; an older one does not; tombstones merge by max', () => {
    const a = doc((d) => d.journal.entries.push(entry('1', T(1), T(3)), entry('2', T(1), T(9))));
    const b = doc((d) => (d.journal.deleted = { '1': T(4), '2': T(4) }));
    const c = doc((d) => (d.journal.deleted = { '1': T(2) }));
    const m = mergeDocs(mergeDocs(a, b), c);
    expect(m.journal.entries.map((e) => e.id)).toEqual(['2']);
    expect(m.journal.deleted).toEqual({ '1': T(4), '2': T(4) });
  });

  it('saved verses use updatedAt, else createdAt', () => {
    const v = (color: 'gold' | 'rose', createdAt: string, updatedAt?: string): SavedVerse => ({ id: 's', startOrd: 1, endOrd: 1, createdAt, color, updatedAt });
    expect(mergeDocs(doc((d) => d.saved.verses.push(v('gold', T(1)))), doc((d) => d.saved.verses.push(v('rose', T(1), T(2))))).saved.verses[0].color).toBe('rose');
    const gone = mergeDocs(doc((d) => d.saved.verses.push(v('gold', T(1), T(2)))), doc((d) => (d.saved.deleted = { s: T(3) })));
    expect(gone.saved.verses).toEqual([]);
  });
});

describe('progress', () => {
  it('unions read records', () => {
    const a = doc((d) => (d.progress.read['JHN.3'] = { first: T(2), last: T(5), count: 2 }));
    const b = doc((d) => (d.progress.read['JHN.3'] = { first: T(1), last: T(3), count: 3 }));
    expect(mergeDocs(a, b).progress.read['JHN.3']).toEqual({ first: T(1), last: T(5), count: 3 });
  });

  it('a newer unread mark removes the chapter and its manual log events; an older one is dropped', () => {
    const a = doc((d) => {
      d.progress.read['JHN.3'] = { first: T(1), last: T(2), count: 1 };
      d.progress.read['ROM.8'] = { first: T(1), last: T(9), count: 1 };
      d.progress.log.push({ key: 'JHN.3', at: T(1), day: '2026-11-01', source: 'manual' }, { key: 'JHN.3', at: T(1), day: '2026-11-01', source: 'daily' });
    });
    const b = doc((d) => (d.progress.unread = { 'JHN.3': T(3), 'ROM.8': T(3) }));
    const m = visibleProgress(mergeDocs(a, b).progress);
    expect(Object.keys(m.read)).toEqual(['ROM.8']);
    expect(m.unread).toEqual({ 'JHN.3': T(3) });
    expect(m.log.map((e) => e.source)).toEqual(['daily']);
  });

  it('unions the log by key|day|source, sorted by time', () => {
    const e = (key: string, at: string, source: 'daily' | 'reader' = 'daily') => ({ key, at, day: at.slice(0, 10), source });
    const a = doc((d) => d.progress.log.push(e('A.1', '2026-11-02T08:00:00.000Z'), e('A.1', '2026-11-01T09:00:00.000Z')));
    const b = doc((d) => d.progress.log.push(e('A.1', '2026-11-01T07:00:00.000Z'), e('A.1', '2026-11-01T07:30:00.000Z', 'reader')));
    expect(mergeDocs(a, b).progress.log.map((x) => `${x.at.slice(5, 16)} ${x.source}`)).toEqual(['11-01T07:00 daily', '11-01T07:30 reader', '11-02T08:00 daily']);
  });
});

describe('daily', () => {
  const day = (o: Partial<DailyEntry>): DailyEntry => ({ key: 'GEN.1', scope: 'whole', drawnAt: T(1), rerolls: 0, passed: [], ...o });
  const merge = (x: DailyEntry, y: DailyEntry) => mergeDocs(doc((d) => (d.daily.days['2026-11-01'] = x)), doc((d) => (d.daily.days['2026-11-01'] = y))).daily.days['2026-11-01'];

  it('completed beats uncompleted, earlier completion wins', () => {
    expect(merge(day({ key: 'A.1', rerolls: 2 }), day({ key: 'B.1', completedAt: T(5) })).key).toBe('B.1');
    expect(merge(day({ key: 'A.1', completedAt: T(6) }), day({ key: 'B.1', completedAt: T(5) })).key).toBe('B.1');
  });
  it('then more rerolls, then the earlier draw; passed lists are united', () => {
    expect(merge(day({ key: 'A.1', rerolls: 1, passed: ['X.1'] }), day({ key: 'B.1', passed: ['Y.1'] }))).toMatchObject({ key: 'A.1', passed: ['X.1', 'Y.1'] });
    // Same draw, different length chosen: the later switch wins and carries its length and cache.
    const shortE = day({ key: 'A.1', length: 'short', drawn: { short: 'A.1', long: 'B.1' }, lengthAt: T(3) });
    const longE = day({ key: 'B.1', length: 'long', drawn: { short: 'A.1', long: 'B.1' }, lengthAt: T(4) });
    expect(merge(shortE, longE)).toMatchObject({ key: 'B.1', length: 'long', drawn: { short: 'A.1', long: 'B.1' } });
    expect(merge(longE, shortE).key).toBe('B.1');
    // A legacy entry without the new fields still merges.
    expect(merge(day({ key: 'A.1' }), longE).key).toBe('B.1');
    expect(merge(day({ key: 'A.1', drawnAt: T(3) }), day({ key: 'B.1', drawnAt: T(2) })).key).toBe('B.1');
  });
});

describe('settings', () => {
  it('last write wins as a whole; "since" is the earliest', () => {
    const s = syncedSettings(defaultSettings());
    const a = doc((d) => (d.settings = { data: { ...s, name: 'Old', since: T(1) }, updatedAt: T(2) }));
    const b = doc((d) => (d.settings = { data: { ...s, name: 'New', since: T(5) }, updatedAt: T(3) }));
    expect(mergeDocs(a, b).settings).toMatchObject({ updatedAt: T(3), data: { name: 'New', since: T(1) } });
    expect(mergeDocs(a, emptyDoc()).settings.data?.name).toBe('Old');
  });
  it('device-only fields never travel', () => {
    const s = syncedSettings({ ...defaultSettings(), onboarded: true });
    expect('onboarded' in s).toBe(false);
    expect('push' in s.reminder).toBe(false);
  });
});

it('drops tombstones older than 180 days, with what they hide', () => {
  const now = new Date('2026-11-28T00:00:00Z');
  const old = '2026-01-02T00:00:00.000Z';
  const d = doc((x) => {
    x.journal.deleted = { a: old, b: '2026-11-01T00:00:00.000Z' };
    x.progress.read['GEN.1'] = { first: '2026-01-01T00:00:00.000Z', last: '2026-01-01T00:00:00.000Z', count: 1 };
    x.progress.unread = { 'GEN.1': old };
  });
  const c = compactDoc(d, now);
  expect(c.journal.deleted).toEqual({ b: '2026-11-01T00:00:00.000Z' });
  expect(c.progress.read).toEqual({});
  expect(c.progress.unread).toEqual({});
});
