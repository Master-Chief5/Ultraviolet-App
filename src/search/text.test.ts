import { describe, expect, it } from 'vitest';
import { editDistance, foldWord, normalizeText, stem, tokenize, titleCase } from './text';
import { parseQuery, positiveWords, resolveScope } from './query';
import { fuse, idealScore, mergeOverlaps } from './fusion';
import { expansionsFor } from './expansions';

const same = (...ws: string[]) => expect(new Set(ws.map(stem)).size, ws.join('/')).toBe(1);

describe('stemmer', () => {
  it('conflates inflections and KJV verb endings', () => {
    same('love', 'loved', 'loves', 'loving', 'loveth', 'lovest');
    same('bless', 'blessed', 'blessing', 'blesseth', 'blessings');
    same('believe', 'believed', 'believeth', 'believing', 'believes');
    same('sin', 'sins', 'sinned', 'sinning');
    same('forgive', 'forgiveness', 'forgiving', 'forgiven', 'forgave');
    same('know', 'knowest', 'knoweth', 'knew', 'known');
    same('say', 'saith', 'said', 'says');
    same('have', 'hath', 'hast', 'has');
    same('do', 'doeth', 'doth', 'does', 'did');
    same('speak', 'spake', 'spoke', 'spoken');
    same('city', 'cities');
    same('church', 'churches');
    same('worry', 'worried', 'worries', 'worrying');
    same('quick', 'quickly');
    same('happy', 'happily', 'happiness');
    same('lonely', 'loneliness');
    same('run', 'running', 'ran');
    same('child', 'children');
    same('rejoice', 'rejoiced', 'rejoiceth');
    same('you', 'thee', 'thou', 'ye');
  });

  it('leaves words that only look inflected alone', () => {
    for (const w of ['rest', 'priest', 'forest', 'king', 'thing', 'evening', 'need', 'witness', 'jesus', 'moses', 'holy', 'only', 'family', 'is', 'his'])
      expect(stem(w)).toBe(w);
    expect(stem('priests')).toBe('priest');
    expect(stem('kings')).toBe('king');
    expect(stem('witnesses')).toBe('witness');
    expect(stem('the')).toBe('the');
  });
});

describe('tokenizer', () => {
  it('folds case, accents, curly quotes and possessives with correct offsets', () => {
    const text = 'God’s “Café” — Jesus’ words; DON’T well-pleased';
    const toks = tokenize(text);
    expect(toks.map((t) => t.word)).toEqual(['god', 'cafe', 'jesus', 'words', 'dont', 'well', 'pleased']);
    for (const t of toks) expect(foldWord(text.slice(t.start, t.end))).toBe(t.word);
    expect(normalizeText('  The LORD’s   PRAYER!! ')).toBe('the lord prayer');
    expect(tokenize('!!! ... ???')).toEqual([]);
    expect(tokenize('')).toEqual([]);
  });

  it('computes bounded edit distance with transpositions', () => {
    expect(editDistance('forgivness', 'forgiveness', 2)).toBe(1);
    expect(editDistance('recieve', 'receive', 2)).toBe(1);
    expect(editDistance('abc', 'xyz', 1)).toBe(2);
    expect(editDistance('same', 'same')).toBe(0);
  });

  it('title-cases topic names', () => {
    expect(titleCase('fear of the future')).toBe('Fear of the Future');
  });
});

describe('query parser', () => {
  it('parses words, phrases, exclusions, OR, wildcards and scopes', () => {
    const q = parseQuery('shepherd "still waters" -wolf -"false prophets" joy OR gladness redeem* in:psalms');
    expect(q.clauses).toHaveLength(4);
    expect(q.clauses[0][0]).toMatchObject({ type: 'word', word: { word: 'shepherd' } });
    expect(q.clauses[1][0]).toMatchObject({ type: 'phrase', text: 'still waters' });
    expect(q.clauses[2].map((a) => (a.type === 'word' ? a.word.word : ''))).toEqual(['joy', 'gladness']);
    expect(q.clauses[3][0]).toMatchObject({ type: 'word', word: { word: 'redeem', prefix: true } });
    expect(q.excluded.map((a) => (a.type === 'word' ? a.word.word : a.text))).toEqual(['wolf', 'false prophets']);
    expect(q.books).toEqual([18]);
    expect(q.scopeLabels).toEqual(['Psalms']);
    expect(q.hasOperators).toBe(true);
    expect(q.freeText).toBe('shepherd still waters joy gladness redeem');
  });

  it('resolves testament, group and book scopes and intersects them', () => {
    expect(resolveScope('nt')!.books).toHaveLength(27);
    expect(resolveScope('gospels')!.books).toEqual([39, 40, 41, 42]);
    expect(resolveScope('song-of-songs')!.books).toEqual([21]);
    expect(resolveScope('prophets')!.books).toHaveLength(17);
    expect(resolveScope('nowhere')).toBeUndefined();
    const q = parseQuery('light in:nt in:jn in:"no such"');
    expect(q.books).toEqual([42]);
    expect(q.unknownScopes).toEqual(['no such']);
  });

  it('survives hostile input', () => {
    for (const s of ['', '   ', '"', '-', 'OR', '***', '(a|b)[c]{d}^$\\', '"unclosed phrase', 'in:', '-"', 'x'.repeat(5000), '🙏 שָׁלוֹם']) {
      const q = parseQuery(s);
      expect(q.clauses.length).toBeLessThanOrEqual(24);
    }
    expect(positiveWords(parseQuery('to be or not to be')).map((w) => w.word)).toEqual(['to', 'be', 'or', 'not', 'to', 'be']);
    expect(parseQuery('word ' .repeat(100)).clauses).toHaveLength(24);
  });
});

describe('fusion', () => {
  it('rewards agreement and maps single verses into covering ranges', () => {
    const fused = fuse([
      { source: 'topic', weight: 1, items: [{ startOrd: 10, endOrd: 12, topics: ['x'] }, { startOrd: 50, endOrd: 50 }] },
      { source: 'words', weight: 1, items: [{ startOrd: 11, endOrd: 11 }, { startOrd: 99, endOrd: 99 }] },
      { source: 'meaning', weight: 1, items: [{ startOrd: 99, endOrd: 99 }, { startOrd: 12, endOrd: 12 }] },
    ]);
    expect(fused[0]).toMatchObject({ startOrd: 10, endOrd: 12, topics: ['x'] });
    expect(Object.keys(fused[0].ranks).sort()).toEqual(['meaning', 'topic', 'words']);
    expect(fused[1]).toMatchObject({ startOrd: 99, endOrd: 99 });
    expect(fused.map((c) => c.startOrd)).toEqual([10, 99, 50]);
    expect(fused[0].score).toBeLessThanOrEqual(idealScore([
      { source: 'topic', weight: 1, items: [{ startOrd: 0, endOrd: 0 }] },
      { source: 'words', weight: 1, items: [{ startOrd: 0, endOrd: 0 }] },
      { source: 'meaning', weight: 1, items: [{ startOrd: 0, endOrd: 0 }] },
    ]));
  });

  it('ignores zero-weight sources and merges overlapping ranges', () => {
    const fused = fuse([
      { source: 'topic', weight: 1, items: [{ startOrd: 1, endOrd: 5 }, { startOrd: 4, endOrd: 8 }, { startOrd: 3, endOrd: 40 }] },
      { source: 'words', weight: 0, items: [{ startOrd: 200, endOrd: 200 }] },
    ], { maxMergedSpan: 10 });
    expect(fused.some((c) => c.startOrd === 200)).toBe(false);
    expect(fused[0]).toMatchObject({ startOrd: 1, endOrd: 8 });
    expect(fused).toHaveLength(2);
    expect(mergeOverlaps([], 5)).toEqual([]);
  });
});

describe('vocabulary expansions', () => {
  it('maps modern words to biblical vocabulary by stem', () => {
    expect(expansionsFor(stem('anxiety'))).toEqual(expect.arrayContaining([stem('anxious'), stem('worry')]));
    expect(expansionsFor(stem('loneliness'))).toEqual(expect.arrayContaining([stem('alone'), stem('forsaken')]));
    expect(expansionsFor(stem('depressed'))).toContain(stem('downcast'));
    expect(expansionsFor(stem('banana'))).toEqual([]);
  });
});
