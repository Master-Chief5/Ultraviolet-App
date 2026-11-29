import { describe, expect, it } from 'vitest';
import { drawChapter, lengthInfo, LENGTHS, LONG_MIN_MINUTES, scopeChapters, SCOPES, unreadInScope } from './daily';
import { ALL_CHAPTER_KEYS, chapterMinutes, chapterWords, parseChapterKey } from './canon';
import { summarize, streaks, pace, formatPercent, activityByDay } from './stats';
import { addDays } from './dates';

describe('daily draw', () => {
  it('is deterministic for a day and varies across days', () => {
    const a = drawChapter({ seed: 42, day: '2026-11-28', scope: 'whole', read: {} });
    const b = drawChapter({ seed: 42, day: '2026-11-28', scope: 'whole', read: {} });
    expect(a).toBe(b);
    const days = new Set<string>();
    for (let i = 0; i < 60; i++) days.add(drawChapter({ seed: 42, day: addDays('2026-01-01', i), scope: 'whole', read: {} }));
    expect(days.size).toBeGreaterThan(50);
  });
  it('never repeats a read chapter until the scope is finished, and covers the whole Bible', () => {
    const read = new Set<string>();
    let day = '2026-01-01';
    for (let i = 0; i < ALL_CHAPTER_KEYS.length; i++) {
      const k = drawChapter({ seed: 7, day, scope: 'whole', read });
      expect(read.has(k)).toBe(false);
      expect(parseChapterKey(k)).toBeDefined();
      read.add(k);
      day = addDays(day, 1);
    }
    expect(read.size).toBe(1189);
    expect(unreadInScope('whole', read)).toBe(0);
    // after completion it still draws something valid
    expect(parseChapterKey(drawChapter({ seed: 7, day, scope: 'whole', read }))).toBeDefined();
  });
  it('respects scope and avoid, and rerolls differ', () => {
    for (const s of SCOPES) {
      const pool = new Set(scopeChapters(s.id));
      expect(pool.size).toBeGreaterThan(0);
      expect(pool.has(drawChapter({ seed: 1, day: '2026-03-03', scope: s.id, read: {} }))).toBe(true);
    }
    expect(scopeChapters('gospels')).toHaveLength(89);
    expect(scopeChapters('nt')).toHaveLength(260);
    const first = drawChapter({ seed: 9, day: '2026-05-05', scope: 'gospels', read: {} });
    const second = drawChapter({ seed: 9, day: '2026-05-05', scope: 'gospels', read: {}, attempt: 1, avoid: [first] });
    expect(second).not.toBe(first);
  });
  it('prefers the stalest chapters once everything is read', () => {
    const pool = scopeChapters('gospels');
    const read: Record<string, true> = {};
    const lastRead: Record<string, string> = {};
    pool.forEach((k, i) => {
      read[k] = true;
      lastRead[k] = new Date(2026, 0, 1 + i).toISOString();
    });
    const k = drawChapter({ seed: 3, day: '2026-09-09', scope: 'gospels', read, lastRead });
    expect(pool.indexOf(k)).toBeLessThan(Math.ceil(pool.length / 3));
  });
});

describe('stats', () => {
  it('summarises progress by verses and chapters', () => {
    const s0 = summarize({});
    expect(s0.fraction).toBe(0);
    expect(s0.chaptersTotal).toBe(1189);
    const read: Record<string, true> = { 'PSA.117': true, 'PSA.119': true, 'JUD.1': true };
    const s = summarize(read);
    expect(s.chaptersRead).toBe(3);
    expect(s.versesRead).toBe(2 + 176 + 25);
    expect(s.booksCompleted).toBe(1);
    expect(s.booksStarted).toBe(2);
    expect(s.testaments.NT.chaptersRead).toBe(1);
    expect(s.groups.find((g) => g.id === 'wisdom')?.chaptersRead).toBe(2);
    const all: Record<string, true> = {};
    ALL_CHAPTER_KEYS.forEach((k) => (all[k] = true));
    expect(summarize(all).fraction).toBe(1);
    expect(summarize(all).booksCompleted).toBe(66);
  });
  it('formats percentages honestly', () => {
    expect(formatPercent(0)).toBe('0%');
    expect(formatPercent(0.0004)).toBe('<0.1%');
    expect(formatPercent(0.034)).toBe('3.4%');
    expect(formatPercent(0.42)).toBe('42%');
    expect(formatPercent(0.9995)).toBe('99.9%');
    expect(formatPercent(1)).toBe('100%');
  });
  it('computes streaks with a grace day', () => {
    const ev = (day: string, source = 'daily') => ({ key: 'GEN.1', day, at: `${day}T08:00:00.000Z`, source });
    const log = [ev('2026-11-20'), ev('2026-11-21'), ev('2026-11-22'), ev('2026-11-25'), ev('2026-11-26'), ev('2026-11-27')];
    expect(streaks(log, '2026-11-27')).toMatchObject({ current: 3, longest: 3, today: true, atRisk: false, totalDays: 6 });
    expect(streaks(log, '2026-11-28')).toMatchObject({ current: 3, today: false, atRisk: true });
    expect(streaks(log, '2026-11-29')).toMatchObject({ current: 0, longest: 3 });
    expect(streaks([ev('2026-11-27', 'manual')], '2026-11-27').current).toBe(0);
    expect(streaks([], '2026-11-27').current).toBe(0);
    expect(activityByDay(log).get('2026-11-20')).toBe(1);
  });
  it('estimates pace', () => {
    const log = Array.from({ length: 10 }, (_, i) => ({
      key: `GEN.${i + 1}`,
      day: addDays('2026-11-18', i),
      at: '',
      source: 'daily',
    }));
    const p = pace(log, 10, '2026-11-27');
    expect(p.chaptersPerDay).toBeCloseTo(1);
    expect(p.daysToFinish).toBe(1179);
    expect(pace([], 0).chaptersPerDay).toBe(0);
  });
});

describe('reading length', () => {
  it('bands are word-count based, non-empty and roughly a third each', () => {
    expect(ALL_CHAPTER_KEYS.reduce((n, k) => n + chapterWords(k), 0)).toBeGreaterThan(700_000);
    expect(ALL_CHAPTER_KEYS.every((k) => chapterWords(k) > 0)).toBe(true);
    const share = (id: 'short' | 'long') => ALL_CHAPTER_KEYS.filter(lengthInfo(id).includes).length / ALL_CHAPTER_KEYS.length;
    expect(share('short')).toBeGreaterThan(0.28);
    expect(share('short')).toBeLessThan(0.4);
    expect(share('long')).toBeGreaterThan(0.28);
    expect(share('long')).toBeLessThan(0.45);
    expect(ALL_CHAPTER_KEYS.filter(lengthInfo('any').includes)).toHaveLength(1189);
    expect(chapterMinutes('PSA.117')).toBe(1);
    expect(chapterMinutes('PSA.119')).toBeGreaterThanOrEqual(LONG_MIN_MINUTES);
    expect(LENGTHS.map((l) => l.id)).toEqual(['short', 'any', 'long']);
    for (const s of SCOPES) {
      const pool = scopeChapters(s.id);
      expect(pool.some(lengthInfo('short').includes) || s.id === 'law').toBe(true);
      expect(pool.some(lengthInfo('long').includes)).toBe(true);
    }
  });
  it('draws inside the band while it has unread chapters, then falls back gracefully', () => {
    for (const length of ['short', 'long'] as const) {
      const band = lengthInfo(length);
      const read = new Set<string>();
      let day = '2026-01-01';
      const inBand = scopeChapters('gospels').filter(band.includes).length;
      for (let i = 0; i < 89; i++) {
        const k = drawChapter({ seed: 3, day, scope: 'gospels', read, length });
        expect(read.has(k)).toBe(false);
        expect(band.includes(k)).toBe(i < inBand);
        read.add(k);
        day = addDays(day, 1);
      }
      expect(parseChapterKey(drawChapter({ seed: 3, day, scope: 'gospels', read, length }))).toBeDefined();
    }
  });
  it('is deterministic, and the default is the original draw', () => {
    const base = { seed: 11, day: '2026-11-29', scope: 'whole' as const, read: {} };
    expect(drawChapter({ ...base, length: 'long' })).toBe(drawChapter({ ...base, length: 'long' }));
    expect(drawChapter({ ...base, length: 'any' })).toBe(drawChapter(base));
    expect(lengthInfo('short').includes(drawChapter({ ...base, length: 'short' }))).toBe(true);
  });
});
