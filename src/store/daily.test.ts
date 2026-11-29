import { beforeEach, describe, expect, it } from 'vitest';
import { lengthInfo } from '@/lib/daily';
import { useDaily, type DailyEntry } from './daily';
import { useProgress } from './progress';
import { useSettings } from './settings';

const DAY = '2026-11-29';
const daily = () => useDaily.getState();

describe('daily store: reading length', () => {
  beforeEach(() => {
    useSettings.getState().reset();
    useSettings.getState().update({ seed: 5, readingLength: 'any' });
    useProgress.getState().reset();
    daily().reset();
  });

  it('flipping lengths returns the same passages and does not use a draw', () => {
    daily().ensureToday(DAY);
    const short = daily().setLength('short', DAY)!.key;
    expect(lengthInfo('short').includes(short)).toBe(true);
    const long = daily().setLength('long', DAY)!.key;
    expect(lengthInfo('long').includes(long)).toBe(true);
    expect(daily().setLength('short', DAY)!.key).toBe(short);
    expect(daily().setLength('long', DAY)!.key).toBe(long);
    expect(daily().rerollsLeft(DAY)).toBe(3);
    expect(useSettings.getState().readingLength).toBe('long');
  });

  it('a redraw stays within the current length and is remembered for it', () => {
    daily().ensureToday(DAY);
    const short = daily().setLength('short', DAY)!.key;
    const long = daily().setLength('long', DAY)!.key;
    const again = daily().reroll(DAY)!;
    expect(again.key).not.toBe(long);
    expect(lengthInfo('long').includes(again.key)).toBe(true);
    expect(daily().rerollsLeft(DAY)).toBe(2);
    expect(daily().setLength('short', DAY)!.key).toBe(short);
    expect(daily().setLength('long', DAY)!.key).toBe(again.key);
  });

  it('uses the standing preference for a new day', () => {
    useSettings.getState().update({ readingLength: 'short' });
    const e = daily().ensureToday(DAY);
    expect(e.length).toBe('short');
    expect(lengthInfo('short').includes(e.key)).toBe(true);
  });

  it('a completed day is frozen', () => {
    const e = daily().ensureToday(DAY);
    daily().complete(DAY);
    const after = daily().setLength('long', DAY)!;
    expect(after.key).toBe(e.key);
    expect(after.length).toBe('any');
    expect(useSettings.getState().readingLength).toBe('long');
  });

  it('works with a legacy entry without the new fields', () => {
    const legacy: DailyEntry = { key: 'GEN.1', scope: 'whole', drawnAt: `${DAY}T07:00:00.000Z`, rerolls: 1, passed: ['EXO.3'] };
    daily().replace({ days: { [DAY]: legacy } });
    expect(daily().ensureToday(DAY).key).toBe('GEN.1');
    const short = daily().setLength('short', DAY)!;
    expect(short.key).not.toBe('GEN.1');
    expect(short.rerolls).toBe(1);
    expect(daily().setLength('any', DAY)!.key).toBe('GEN.1');
    expect(daily().reroll(DAY)!.passed).toEqual(['EXO.3', 'GEN.1']);
  });
});
