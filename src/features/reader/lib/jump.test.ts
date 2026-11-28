import { describe, expect, it } from 'vitest';
import { jumpSuggestions } from './jump';

describe('jumpSuggestions', () => {
  it('parses a verse reference first', () => {
    const [s] = jumpSuggestions('jn 3:16');
    expect(s.kind).toBe('passage');
    if (s.kind === 'passage') {
      expect(s.bookId).toBe('JHN');
      expect(s.chapter).toBe(3);
      expect(s.verse).toBe(16);
    }
  });
  it('handles chapter-only and ranges', () => {
    const [a] = jumpSuggestions('ps 23');
    expect(a.kind === 'passage' && a.label).toBe('Psalm 23');
    const [b] = jumpSuggestions('rom 8:28-30');
    expect(b.kind === 'passage' && b.endVerse).toBe(30);
  });
  it('suggests books for a prefix', () => {
    const s = jumpSuggestions('rom');
    expect(s.some((x) => x.kind === 'book' && x.book.id === 'ROM')).toBe(true);
    expect(jumpSuggestions('')).toEqual([]);
    expect(jumpSuggestions('zzzz')).toEqual([]);
  });
});
