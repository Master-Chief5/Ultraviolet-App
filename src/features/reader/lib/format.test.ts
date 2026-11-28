import { describe, expect, it } from 'vitest';
import { clip, formatCopy, percentTick, plural, rangeReference, rangeText, readingTimeLabel } from './format';

const verses = [
  { n: 16, text: 'For God so loved the world that He gave His one and only Son,' },
  { n: 17, text: 'For God did not send His Son into the world to condemn the world.' },
  { n: 19, text: 'And this is the verdict.' },
];

describe('rangeText', () => {
  it('returns one verse', () => {
    expect(rangeText(verses, { start: 16, end: 16 })).toBe(verses[0].text);
  });
  it('joins a range with spaces and skips verses that are not in the translation', () => {
    expect(rangeText(verses, { start: 16, end: 19 })).toBe(`${verses[0].text} ${verses[1].text} ${verses[2].text}`);
  });
  it('is empty when nothing is in range', () => {
    expect(rangeText(verses, { start: 1, end: 3 })).toBe('');
  });
});

describe('rangeReference', () => {
  it('formats single verses and ranges', () => {
    expect(rangeReference('JHN', 3, { start: 16, end: 16 })).toBe('John 3:16');
    expect(rangeReference('JHN', 3, { start: 16, end: 18 })).toBe('John 3:16–18');
    expect(rangeReference('PSA', 23, { start: 1, end: 4 })).toBe('Psalm 23:1–4');
    expect(rangeReference('SNG', 2, { start: 4, end: 4 })).toBe('Song of Solomon 2:4');
  });
});

describe('formatCopy', () => {
  it('puts the reference and translation under the text', () => {
    expect(formatCopy('Jesus wept.', 'John 11:35', 'bsb')).toBe('Jesus wept.\n— John 11:35 (BSB)');
  });
  it('collapses stray whitespace', () => {
    expect(formatCopy('  Jesus \n wept.  ', 'John 11:35', 'KJV')).toBe('Jesus wept.\n— John 11:35 (KJV)');
  });
  it('works without a translation or without text', () => {
    expect(formatCopy('Jesus wept.', 'John 11:35')).toBe('Jesus wept.\n— John 11:35');
    expect(formatCopy('', 'John 11:35', 'WEB')).toBe('John 11:35 (WEB)');
  });
});

describe('small formatters', () => {
  it('plural', () => {
    expect(plural(1, 'verse')).toBe('1 verse');
    expect(plural(36, 'verse')).toBe('36 verses');
    expect(plural(0, 'verse')).toBe('0 verses');
    expect(plural(2, 'day', 'days in a row')).toBe('2 days in a row');
  });
  it('readingTimeLabel never drops below a minute', () => {
    expect(readingTimeLabel(0)).toBe('1 min read');
    expect(readingTimeLabel(4.6)).toBe('5 min read');
  });
  it('percentTick', () => {
    expect(percentTick(0)).toBe('0%');
    expect(percentTick(0.00004)).toBe('0.1%');
    expect(percentTick(0.0342)).toBe('3.4%');
    expect(percentTick(0.42)).toBe('42%');
    expect(percentTick(0.999)).toBe('99%');
    expect(percentTick(1)).toBe('100%');
    expect(percentTick(Number.NaN)).toBe('0%');
    expect(percentTick(4)).toBe('100%');
  });
  it('clip cuts on a word boundary', () => {
    expect(clip('short', 20)).toBe('short');
    expect(clip('The LORD is my shepherd; I shall not want.', 24)).toBe('The LORD is my shepherd…');
    expect(clip('Supercalifragilisticexpialidocious', 10)).toBe('Supercalif…');
  });
});
