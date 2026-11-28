import { describe, expect, it } from 'vitest';
import type { JournalEntry } from '@/store/journal';
import {
  agoLabel,
  cardText,
  excerpt,
  filterEntries,
  firstLine,
  groupByMonth,
  journalStats,
  journalToMarkdown,
  journalToText,
  neighbours,
  normalizeTag,
  onThisDay,
  paragraphs,
  passageFromParams,
  queryTerms,
  refLabel,
  sortEntries,
  suggestTags,
  tagCounts,
} from './lib';
import { nextPrompt, pickPrompt, promptsFor } from './prompts';

let n = 0;
function entry(p: Partial<JournalEntry> = {}): JournalEntry {
  n++;
  const day = p.day ?? '2026-11-20';
  const iso = p.createdAt ?? `${day}T07:${String(n % 60).padStart(2, '0')}:00.000Z`;
  return {
    id: `e${n}`,
    kind: 'reflection',
    createdAt: iso,
    updatedAt: iso,
    day,
    title: '',
    body: 'Body',
    tags: [],
    via: 'typed',
    pinned: false,
    daily: false,
    ...p,
  };
}

describe('text helpers', () => {
  it('excerpts at a word boundary', () => {
    const s = 'one two three four five six seven eight nine ten';
    expect(excerpt(s, 100)).toBe(s);
    expect(excerpt(s, 20)).toBe('one two three four…');
    expect(excerpt('  a \n\n b  ')).toBe('a b');
  });

  it('takes the first sentence as a heading', () => {
    expect(firstLine('Grace is enough. And more.')).toBe('Grace is enough.');
    expect(firstLine('A line\nanother')).toBe('A line');
  });

  it('does not repeat the heading in the excerpt', () => {
    expect(cardText({ title: '', body: 'Grace is enough. And more after.' })).toEqual({
      heading: 'Grace is enough.',
      excerpt: 'And more after.',
    });
    expect(cardText({ title: 'T', body: 'Body text' })).toEqual({
      heading: 'T',
      excerpt: 'Body text',
    });
  });

  it('keeps paragraphs and line breaks', () => {
    expect(paragraphs('a\nb\n\n\nc\r\n\r\nd')).toEqual([['a', 'b'], ['c'], ['d']]);
    expect(paragraphs('  \n\n')).toEqual([]);
  });

  it('validates composer passages', () => {
    expect(passageFromParams({})).toBeUndefined();
    expect(passageFromParams({ bookId: 'jhn', chapter: 3, verse: 16, endVerse: 99 })).toEqual({
      bookId: 'JHN',
      chapter: 3,
      verse: 16,
      endVerse: 36,
    });
    expect(passageFromParams({ bookId: 'JHN', chapter: 3, verse: 16, endVerse: 2 })).toEqual({
      bookId: 'JHN',
      chapter: 3,
      verse: 16,
    });
    expect(passageFromParams({ bookId: 'JHN', chapter: 22 })).toBe('invalid');
    expect(passageFromParams({ bookId: 'XYZ', chapter: 1 })).toBe('invalid');
    expect(passageFromParams({ bookId: 'JHN' })).toBe('invalid');
    expect(passageFromParams({ bookId: 'JHN', chapter: 3, verse: 40 })).toBe('invalid');
  });

  it('labels references', () => {
    expect(refLabel({ bookId: 'JHN', chapter: 3 })).toBe('John 3');
    expect(refLabel({ bookId: 'JHN', chapter: 3, verse: 16, endVerse: 18 })).toBe('John 3:16–18');
    expect(refLabel({ bookId: 'NOPE', chapter: 1 })).toBeUndefined();
  });
});

describe('search and filters', () => {
  const a = entry({
    title: 'Lean not',
    body: 'Trust with all your heart',
    tags: ['trust'],
    ref: { bookId: 'PRO', chapter: 3 },
    mood: 'curious',
  });
  const b = entry({
    body: 'Do not worry about tomorrow',
    kind: 'prayer',
    via: 'voice',
    tags: ['anxiety'],
    ref: { bookId: 'MAT', chapter: 6 },
  });
  const c = entry({ body: 'Café thoughts, mercy renewed', kind: 'note', via: 'mixed' });
  const all = [a, b, c];

  it('matches every word across fields, accent-insensitively', () => {
    expect(filterEntries(all, { q: 'trust heart' })).toEqual([a]);
    expect(filterEntries(all, { q: 'matthew 6' })).toEqual([b]);
    expect(filterEntries(all, { q: 'cafe' })).toEqual([c]);
    expect(filterEntries(all, { q: '#anxiety' })).toEqual([b]);
    expect(filterEntries(all, { q: '"not worry"' })).toEqual([b]);
    expect(filterEntries(all, { q: 'trust worry' })).toEqual([]);
    expect(filterEntries(all, { q: '  ' })).toHaveLength(3);
  });

  it('filters by kind, mood, tag and voice', () => {
    expect(filterEntries(all, { q: '', kind: 'prayer' })).toEqual([b]);
    expect(filterEntries(all, { q: '', mood: 'curious' })).toEqual([a]);
    expect(filterEntries(all, { q: '', tag: 'Trust' })).toEqual([a]);
    expect(filterEntries(all, { q: '', voice: true })).toEqual([b, c]);
  });

  it('parses query terms', () => {
    expect(queryTerms('Hello "new life"  x')).toEqual(['hello', 'new life', 'x']);
  });
});

describe('tags', () => {
  const all = [
    entry({ tags: ['hope', 'grace'] }),
    entry({ tags: ['hope'] }),
    entry({ tags: ['grief'] }),
  ];
  it('counts and suggests', () => {
    const counts = tagCounts(all);
    expect(counts[0]).toEqual({ tag: 'hope', count: 2 });
    expect(suggestTags(counts, 'gr', [])).toEqual(['grace', 'grief']);
    expect(suggestTags(counts, '', ['hope'])).toEqual(['grace', 'grief']);
    expect(suggestTags(counts, 'ope', [])).toEqual(['hope']);
  });
  it('normalises', () => {
    expect(normalizeTag('  #Hard Days, ')).toBe('hard-days');
  });
});

describe('grouping, stats, on this day', () => {
  it('groups by month in order', () => {
    const list = sortEntries([
      entry({ day: '2026-10-02' }),
      entry({ day: '2026-11-03' }),
      entry({ day: '2026-11-01' }),
    ]);
    const groups = groupByMonth(list, 'en-US');
    expect(groups.map((g) => g.key)).toEqual(['2026-11', '2026-10']);
    expect(groups[0].label).toBe('November 2026');
    expect(groups[0].entries).toHaveLength(2);
  });

  it('counts words and days', () => {
    expect(
      journalStats([
        entry({ body: 'a b c', title: 'd', day: '2026-01-01' }),
        entry({ body: 'e', day: '2026-01-01' }),
      ]),
    ).toEqual({
      entries: 2,
      words: 5,
      days: 1,
    });
  });

  it('finds earlier entries on the same calendar day', () => {
    const yearAgo = entry({ day: '2025-11-28' });
    const monthAgo = entry({ day: '2026-10-28' });
    const today = entry({ day: '2026-11-28' });
    const other = entry({ day: '2026-10-27' });
    expect(onThisDay([monthAgo, today, other, yearAgo], '2026-11-28')).toEqual([yearAgo, monthAgo]);
    expect(agoLabel('2025-11-28', '2026-11-28')).toBe('A year ago today');
    expect(agoLabel('2026-10-28', '2026-11-28')).toBe('A month ago today');
    expect(agoLabel('2026-08-28', '2026-11-28')).toBe('3 months ago today');
  });

  it('finds neighbours', () => {
    const x = entry({ createdAt: '2026-01-01T00:00:00Z' });
    const y = entry({ createdAt: '2026-01-02T00:00:00Z' });
    const z = entry({ createdAt: '2026-01-03T00:00:00Z' });
    expect(neighbours([z, x, y], y.id)).toEqual({ older: x, newer: z });
    expect(neighbours([x], 'missing')).toEqual({});
  });
});

describe('export', () => {
  const fmt = (iso: string) => iso.slice(0, 10);
  const e1 = entry({
    title: 'Lean not',
    body: 'First line.\n\nSecond paragraph.',
    tags: ['trust', 'wisdom'],
    ref: { bookId: 'PRO', chapter: 3, verse: 5, endVerse: 6 },
    prompt: 'What stayed with you?',
    mood: 'curious',
    createdAt: '2026-11-02T08:00:00.000Z',
  });
  const e2 = entry({
    body: 'Untitled thought here. More.',
    kind: 'prayer',
    createdAt: '2026-11-05T08:00:00.000Z',
  });

  it('builds markdown newest first', () => {
    const md = journalToMarkdown([e1, e2], {
      formatDate: fmt,
      now: new Date('2026-11-28T00:00:00Z'),
    });
    expect(md.startsWith('# Selah journal\n')).toBe(true);
    expect(md).toContain('_2 entries · exported 2026-11-28_');
    expect(md.indexOf('## Untitled thought here.')).toBeLessThan(md.indexOf('## Lean not'));
    expect(md).toContain('*2026-11-02 · Proverbs 3:5–6 · Reflection · Curious*');
    expect(md).toContain('> What stayed with you?');
    expect(md).toContain('First line.\n\nSecond paragraph.');
    expect(md).toContain('Tags: #trust #wisdom');
    expect(md).toContain('*2026-11-05 · Prayer*');
  });

  it('builds plain text', () => {
    const txt = journalToText([e1], { formatDate: fmt, now: new Date('2026-11-28T00:00:00Z') });
    expect(txt).toContain('SELAH JOURNAL\n1 entry, exported 2026-11-28');
    expect(txt).toContain('Lean not\n2026-11-02 · Proverbs 3:5–6 · Reflection · Curious');
    expect(txt).toContain('Tags: trust, wisdom');
    expect(txt).not.toContain('#');
  });

  it('handles an empty journal', () => {
    expect(journalToMarkdown([], { formatDate: fmt })).toContain('_0 entries');
  });
});

describe('prompts', () => {
  it('chooses by kind and passage', () => {
    expect(promptsFor('reflection', true)).toContain('What word or phrase stayed with you?');
    expect(promptsFor('prayer', true)).toContain('What do you want to say back to Him?');
    expect(promptsFor('note', false).length).toBeGreaterThan(1);
  });
  it('avoids the current prompt and cycles', () => {
    const list = promptsFor('reflection', true);
    for (let i = 0; i < 20; i++)
      expect(pickPrompt('reflection', true, () => 0, list[0])).not.toBe(list[0]);
    expect(pickPrompt('reflection', true, () => 0.9999)).toBe(list[list.length - 1]);
    expect(nextPrompt('reflection', true, list[list.length - 1])).toBe(list[0]);
    expect(nextPrompt('prayer', false, 'not in list')).toBe(promptsFor('prayer', false)[0]);
  });
});
