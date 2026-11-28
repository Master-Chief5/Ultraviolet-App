import { describe, expect, it } from 'vitest';
import {
  barHidden,
  chapterStepForKey,
  continueFrom,
  formatQuote,
  inRange,
  isPoetry,
  nextSelection,
  paragraphs,
  rangeFromParams,
  resolveChapter,
} from './reading';

describe('nextSelection', () => {
  it('selects, extends both ways, and clears', () => {
    let s = nextSelection(null, 5);
    expect(s).toEqual({ start: 5, end: 5 });
    s = nextSelection(s, 8);
    expect(s).toEqual({ start: 5, end: 8 });
    s = nextSelection(s, 2);
    expect(s).toEqual({ start: 2, end: 8 });
    expect(nextSelection(s, 6)).toBeNull();
    expect(nextSelection({ start: 3, end: 3 }, 3)).toBeNull();
  });
  it('inRange', () => {
    expect(inRange({ start: 2, end: 4 }, 4)).toBe(true);
    expect(inRange(null, 1)).toBe(false);
  });
});

describe('rangeFromParams', () => {
  it('clamps and validates', () => {
    expect(rangeFromParams(16, undefined, 36)).toEqual({ start: 16, end: 16 });
    expect(rangeFromParams(16, 18, 36)).toEqual({ start: 16, end: 18 });
    expect(rangeFromParams(30, 99, 36)).toEqual({ start: 30, end: 36 });
    expect(rangeFromParams(40, undefined, 36)).toBeNull();
    expect(rangeFromParams(5, 3, 36)).toEqual({ start: 5, end: 5 });
  });
});

describe('formatQuote', () => {
  it('quotes with reference and translation', () => {
    expect(formatQuote('  For God so  loved ', 'John 3:16', 'BSB')).toBe('“For God so loved”\n— John 3:16 (BSB)');
  });
});

describe('isPoetry', () => {
  it('detects wisdom books and Lamentations', () => {
    expect(isPoetry('PSA')).toBe(true);
    expect(isPoetry('JOB')).toBe(true);
    expect(isPoetry('LAM')).toBe(true);
    expect(isPoetry('JHN')).toBe(false);
    expect(isPoetry('XYZ')).toBe(false);
  });
});

describe('paragraphs', () => {
  it('keeps every verse once, in order, breaking only at sentence ends', () => {
    const texts = Array.from({ length: 30 }, (_, i) => (i % 3 === 2 ? 'word '.repeat(20) + 'end.' : 'word '.repeat(20) + 'and'));
    const paras = paragraphs(texts, 60);
    expect(paras.flat()).toEqual(texts.map((_, i) => i));
    expect(paras.length).toBeGreaterThan(1);
    for (const p of paras.slice(0, -1)) expect(texts[p[p.length - 1]].endsWith('.')).toBe(true);
  });
  it('handles empty input', () => {
    expect(paragraphs([])).toEqual([]);
  });
});

describe('barHidden', () => {
  it('hides on scroll down, shows on scroll up, always shown near top', () => {
    expect(barHidden(200, 260, false)).toBe(true);
    expect(barHidden(260, 200, true)).toBe(false);
    expect(barHidden(260, 262, true)).toBe(true);
    expect(barHidden(100, 40, true)).toBe(false);
  });
});

describe('chapterStepForKey', () => {
  it('maps arrows unless typing or a dialog is open', () => {
    expect(chapterStepForKey({ key: 'ArrowRight' })).toBe(1);
    expect(chapterStepForKey({ key: 'ArrowLeft', tag: 'div' })).toBe(-1);
    expect(chapterStepForKey({ key: 'ArrowLeft', tag: 'input' })).toBe(0);
    expect(chapterStepForKey({ key: 'ArrowLeft', editable: true })).toBe(0);
    expect(chapterStepForKey({ key: 'ArrowRight', dialogOpen: true })).toBe(0);
    expect(chapterStepForKey({ key: 'ArrowRight', modifier: true })).toBe(0);
    expect(chapterStepForKey({ key: 'Enter' })).toBe(0);
  });
});

describe('continueFrom / resolveChapter', () => {
  it('returns the chapter after the latest log event', () => {
    const r = continueFrom([
      { key: 'GEN.1', at: '2026-01-02T00:00:00Z' },
      { key: 'MAL.4', at: '2026-01-05T00:00:00Z' },
      { key: 'JHN.3', at: '2026-01-03T00:00:00Z' },
    ]);
    expect(r?.book.id).toBe('MAT');
    expect(r?.chapter).toBe(1);
    expect(continueFrom([])).toBeUndefined();
    expect(continueFrom([{ key: 'REV.22', at: 'x' }])).toBeUndefined();
  });
  it('validates route params', () => {
    expect(resolveChapter('jhn', '3')?.book.id).toBe('JHN');
    expect(resolveChapter('JHN', '22')).toBeUndefined();
    expect(resolveChapter('NOPE', '1')).toBeUndefined();
    expect(resolveChapter('JHN', '3a')).toBeUndefined();
    expect(resolveChapter('JHN', '0')).toBeUndefined();
  });
});
