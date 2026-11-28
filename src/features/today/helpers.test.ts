import { describe, expect, it } from 'vitest';
import {
  buildExcerpt,
  clip,
  cutText,
  findReflection,
  fitEms,
  greetingParts,
  journeyStart,
  markRevealSeen,
  pickTreasure,
  recentReadings,
  resetRevealMemory,
  revealSeen,
  streakCopy,
  stripSuperscription,
  weekDots,
} from './helpers';

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');

describe('excerpt', () => {
  it('stops at a sentence end inside the range', () => {
    const verses = [
      { n: 1, text: 'In the beginning God created the heavens and the earth.' },
      { n: 2, text: 'Now the earth was formless and void, and darkness was over the surface of the deep. And the Spirit of God was hovering over the surface of the waters.' },
      { n: 3, text: 'And God said, “Let there be light,” and there was light.' },
    ];
    const ex = buildExcerpt(verses)!;
    expect(ex.fromVerse).toBe(1);
    expect(ex.text.length).toBeLessThanOrEqual(210);
    expect(ex.text.length).toBeGreaterThan(80);
    expect(ex.text).toMatch(/[.…]$/);
    expect(ex.toVerse).toBe(2);
  });

  it('cuts long text at a word boundary with an ellipsis', () => {
    const out = cutText(words(80), 120);
    expect(out.text.endsWith('…')).toBe(true);
    expect(out.text.length).toBeLessThanOrEqual(120);
    expect(out.text).not.toMatch(/ …$/);
  });

  it('skips empty (omitted) verses and returns undefined when nothing is left', () => {
    expect(buildExcerpt([{ n: 1, text: '' }, { n: 2, text: '  ' }])).toBeUndefined();
    const ex = buildExcerpt([{ n: 1, text: '' }, { n: 2, text: 'Jesus wept.' }])!;
    expect(ex).toMatchObject({ text: 'Jesus wept.', fromVerse: 2, toVerse: 2, truncated: false });
  });

  it('drops a psalm superscription only in Psalms', () => {
    expect(stripSuperscription('Of David. The LORD is my light and my salvation—whom shall I fear?')).toBe(
      'The LORD is my light and my salvation—whom shall I fear?',
    );
    expect(stripSuperscription('Blessed is the man who does not walk in the counsel of the wicked.')).toBe(
      'Blessed is the man who does not walk in the counsel of the wicked.',
    );
    const ex = buildExcerpt([{ n: 1, text: 'A Psalm of David. The LORD is my shepherd; I shall not want.' }], { bookId: 'PSA' })!;
    expect(ex.text.startsWith('The LORD')).toBe(true);
  });

  it('clips user text', () => {
    expect(clip('short')).toBe('short');
    const c = clip(words(60), 50);
    expect(c.length).toBeLessThanOrEqual(50);
    expect(c.endsWith('…')).toBe(true);
  });
});

describe('copy and layout', () => {
  it('measures long names as wider than short ones', () => {
    expect(fitEms('1 Thessalonians')).toBeGreaterThan(fitEms('Job') * 3);
  });

  it('splits the greeting so the name can be accented', () => {
    expect(greetingParts('Good morning', ' Ana ')).toEqual({ lead: 'Good morning,', accent: 'Ana' });
    expect(greetingParts('Good morning', '')).toEqual({ lead: 'Good', accent: 'morning' });
  });

  it('words the streak gently', () => {
    expect(streakCopy({ current: 9, longest: 9, today: false, atRisk: true, totalDays: 20 }).hint).toBe(
      'Read today to keep your 9-day streak',
    );
    expect(streakCopy({ current: 0, longest: 0, today: false, atRisk: false, totalDays: 0 }).hint).toMatch(/begins/);
  });
});

describe('week, lately, reflections, treasury', () => {
  it('builds seven dots ending today', () => {
    const active = new Set(['2026-11-26', '2026-11-27']);
    const dots = weekDots(active, '2026-11-28', '2026-11-24');
    expect(dots).toHaveLength(7);
    expect(dots[6]).toMatchObject({ day: '2026-11-28', state: 'open', isToday: true });
    expect(dots[5].state).toBe('read');
    expect(dots[3].state).toBe('missed'); // 25th, after the journey began
    expect(dots[0].state).toBe('idle'); // 22nd, before it
  });

  it('finds the journey start', () => {
    expect(journeyStart(undefined, '2026-01-02')).toBe('2026-01-02');
    expect(journeyStart('not a date')).toBeUndefined();
  });

  it('lists completed readings before today, newest first', () => {
    const days = {
      '2026-11-28': { key: 'JHN.1', completedAt: 'x' },
      '2026-11-27': { key: 'GEN.1', completedAt: 'x' },
      '2026-11-26': { key: 'EXO.2' },
      '2026-11-25': { key: 'BAD.9', completedAt: 'x' },
      '2026-11-24': { key: 'PSA.23', completedAt: 'x' },
    };
    const out = recentReadings(days, '2026-11-28');
    expect(out.map((r) => r.key)).toEqual(['GEN.1', 'PSA.23']);
    expect(out[1].book.id).toBe('PSA');
  });

  it('prefers the daily reflection for a passage', () => {
    const base = { day: '2026-11-28', ref: { bookId: 'PSA', chapter: 27 } };
    const entries = [
      { ...base, id: 'a', createdAt: '2026-11-28T09:00', daily: false },
      { ...base, id: 'b', createdAt: '2026-11-28T08:00', daily: true },
      { ...base, id: 'c', createdAt: '2026-11-28T10:00', daily: false, ref: { bookId: 'PSA', chapter: 28 } },
    ];
    expect(findReflection(entries, '2026-11-28', 'PSA', 27)?.id).toBe('b');
    expect(findReflection(entries, '2026-11-27', 'PSA', 27)).toBeUndefined();
  });

  it('rotates the treasury by day and covers every verse before repeating', () => {
    const verses = ['a', 'b', 'c', 'd'].map((id, i) => ({ id, startOrd: i, endOrd: i }));
    const days = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'];
    const picks = days.map((d) => pickTreasure(verses, d, 7)!.id);
    expect(new Set(picks).size).toBe(4);
    expect(pickTreasure(verses, '2026-11-01', 7)!.id).toBe(picks[0]);
    expect(pickTreasure([], '2026-11-01')).toBeUndefined();
  });

  it('remembers the reveal per day', () => {
    resetRevealMemory();
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(revealSeen('2026-11-28', storage)).toBe(false);
    markRevealSeen('2026-11-28', storage);
    expect(revealSeen('2026-11-28', storage)).toBe(true);
    resetRevealMemory();
    expect(revealSeen('2026-11-29', storage)).toBe(false);
  });
});
