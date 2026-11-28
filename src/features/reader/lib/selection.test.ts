import { describe, expect, it } from 'vitest';
import { clampRange, inRange, isSingle, rangeSize, stepVerse, tapVerse, type Selection } from './selection';

describe('tapVerse', () => {
  it('selects a verse from nothing', () => {
    expect(tapVerse(null, 16)).toEqual({ start: 16, end: 16 });
  });

  it('clears when the selected verse is tapped again', () => {
    expect(tapVerse({ start: 16, end: 16 }, 16)).toBeNull();
  });

  it('extends a single verse to a range in either direction', () => {
    expect(tapVerse({ start: 16, end: 16 }, 18)).toEqual({ start: 16, end: 18 });
    expect(tapVerse({ start: 16, end: 16 }, 3)).toEqual({ start: 3, end: 16 });
  });

  it('clears a range when a verse inside it (or its edge) is tapped', () => {
    const range = { start: 16, end: 18 };
    expect(tapVerse(range, 17)).toBeNull();
    expect(tapVerse(range, 16)).toBeNull();
    expect(tapVerse(range, 18)).toBeNull();
  });

  it('starts over when a verse outside a range is tapped', () => {
    expect(tapVerse({ start: 16, end: 18 }, 2)).toEqual({ start: 2, end: 2 });
    expect(tapVerse({ start: 16, end: 18 }, 30)).toEqual({ start: 30, end: 30 });
  });

  it('never mutates the current selection', () => {
    const current = Object.freeze({ start: 4, end: 4 });
    const next = tapVerse(current, 9);
    expect(next).not.toBe(current);
    expect(current).toEqual({ start: 4, end: 4 });
  });

  it('ignores nonsense verse numbers', () => {
    const current: Selection = { start: 4, end: 4 };
    expect(tapVerse(current, 0)).toBe(current);
    expect(tapVerse(current, Number.NaN)).toBe(current);
    expect(tapVerse(null, -3)).toBeNull();
  });

  it('walks the full tap cycle: select, extend, clear', () => {
    let s: Selection = null;
    s = tapVerse(s, 5);
    s = tapVerse(s, 8);
    expect(s).toEqual({ start: 5, end: 8 });
    s = tapVerse(s, 6);
    expect(s).toBeNull();
  });
});

describe('range helpers', () => {
  it('inRange / isSingle / rangeSize', () => {
    expect(inRange(null, 3)).toBe(false);
    expect(inRange({ start: 2, end: 4 }, 2)).toBe(true);
    expect(inRange({ start: 2, end: 4 }, 4)).toBe(true);
    expect(inRange({ start: 2, end: 4 }, 5)).toBe(false);
    expect(isSingle({ start: 2, end: 2 })).toBe(true);
    expect(isSingle({ start: 2, end: 3 })).toBe(false);
    expect(rangeSize({ start: 2, end: 2 })).toBe(1);
    expect(rangeSize({ start: 16, end: 18 })).toBe(3);
  });
});

describe('clampRange', () => {
  it('accepts a verse inside the chapter', () => {
    expect(clampRange(16, undefined, 36)).toEqual({ start: 16, end: 16 });
  });
  it('keeps a valid end verse and clamps one past the chapter', () => {
    expect(clampRange(16, 18, 36)).toEqual({ start: 16, end: 18 });
    expect(clampRange(30, 99, 36)).toEqual({ start: 30, end: 36 });
  });
  it('ignores an end verse that is before or equal to the start', () => {
    expect(clampRange(16, 4, 36)).toEqual({ start: 16, end: 16 });
    expect(clampRange(16, 16, 36)).toEqual({ start: 16, end: 16 });
  });
  it('rejects a verse that does not exist', () => {
    expect(clampRange(undefined, 4, 36)).toBeNull();
    expect(clampRange(0, undefined, 36)).toBeNull();
    expect(clampRange(37, undefined, 36)).toBeNull();
    expect(clampRange(1.5, undefined, 36)).toBeNull();
  });
});

describe('stepVerse', () => {
  const numbers = [1, 2, 3, 5, 6]; // verse 4 is omitted in this translation
  it('moves over gaps and stops at the ends', () => {
    expect(stepVerse(numbers, 3, 1)).toBe(5);
    expect(stepVerse(numbers, 5, -1)).toBe(3);
    expect(stepVerse(numbers, 6, 1)).toBe(6);
    expect(stepVerse(numbers, 1, -1)).toBe(1);
    expect(stepVerse(numbers, 2, 99)).toBe(6);
  });
  it('falls back to the first verse for an unknown position', () => {
    expect(stepVerse(numbers, 4, 1)).toBe(1);
    expect(stepVerse([], 4, 1)).toBe(4);
  });
});
