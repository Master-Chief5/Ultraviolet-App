import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { hasCanonShape, verseText, type TranslationData, type TranslationId } from './bible';
import { BOOKS, TOTAL_VERSES, verseFromOrd } from './canon';

const IDS: TranslationId[] = ['bsb', 'kjv', 'web'];

function load(id: TranslationId): TranslationData {
  const file = resolve(process.cwd(), 'public/data/bible', `${id}.json`);
  return JSON.parse(readFileSync(file, 'utf8')) as TranslationData;
}

const DATA = Object.fromEntries(IDS.map((id) => [id, load(id)])) as Record<TranslationId, TranslationData>;

function allVerses(d: TranslationData): string[] {
  return d.books.flat(2);
}

const BOOK = (id: string) => {
  const b = BOOKS.find((x) => x.id === id);
  if (!b) throw new Error(`no book ${id}`);
  return b.index;
};

const SPOT: Record<TranslationId, Record<string, string>> = {
  bsb: {
    'GEN 1:1': 'In the beginning God created the heavens and the earth.',
    'PSA 23:1': 'A Psalm of David. The LORD is my shepherd; I shall not want.',
    'JHN 3:16':
      'For God so loved the world that He gave His one and only Son, that everyone who believes in Him shall not perish but have eternal life.',
    'ROM 8:28':
      'And we know that God works all things together for the good of those who love Him, who are called according to His purpose.',
    'REV 22:21': 'The grace of the Lord Jesus be with all the saints. Amen.',
  },
  kjv: {
    'GEN 1:1': 'In the beginning God created the heaven and the earth.',
    'PSA 23:1': 'A Psalm of David. The LORD is my shepherd; I shall not want.',
    'JHN 3:16':
      'For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.',
    'ROM 8:28':
      'And we know that all things work together for good to them that love God, to them who are the called according to his purpose.',
    'REV 22:21': 'The grace of our Lord Jesus Christ be with you all. Amen.',
  },
  web: {
    'GEN 1:1': 'In the beginning, God created the heavens and the earth.',
    'PSA 23:1': 'A Psalm by David. The LORD is my shepherd; I shall lack nothing.',
    'JHN 3:16':
      'For God so loved the world, that he gave his only born Son, that whoever believes in him should not perish, but have eternal life.',
    'ROM 8:28':
      'We know that all things work together for good for those who love God, for those who are called according to his purpose.',
    'REV 22:21': 'The grace of the Lord Jesus Christ be with all the saints. Amen.',
  },
};

function lookup(d: TranslationData, ref: string): string {
  const m = /^(\w+) (\d+):(\d+)$/.exec(ref);
  if (!m) throw new Error(ref);
  return verseText(d, BOOK(m[1]), Number(m[2]), Number(m[3]));
}

describe.each(IDS)('%s data file', (id) => {
  const d = DATA[id];
  const verses = allVerses(d);

  it('has the right header and canon shape', () => {
    expect(d.id).toBe(id);
    expect(d.abbr).toBe(id.toUpperCase());
    expect(hasCanonShape(d)).toBe(true);
    expect(verses.length).toBe(TOTAL_VERSES);
  });

  it('has plausibly complete text', () => {
    const nonEmpty = verses.filter((v) => v.length > 0).length;
    expect(nonEmpty).toBeGreaterThanOrEqual(31000);
    expect((verses.length - nonEmpty) / verses.length).toBeLessThan(0.003);
  });

  it('is clean plain text', () => {
    const markup = verses.filter((v) => /[[\]{}<>\\¶]/.test(v));
    const strongs = verses.filter((v) => /[A-Za-z]\d+|\d+[A-Za-z]|\b[GH]\d{2,}/.test(v));
    const spacing = verses.filter((v) => /\s{2,}|^\s|\s$|[\t\n ]/.test(v));
    const straightQuote = verses.filter((v) => /["]/.test(v));
    expect(markup.slice(0, 3)).toEqual([]);
    expect(strongs.slice(0, 3)).toEqual([]);
    expect(spacing.slice(0, 3)).toEqual([]);
    expect(straightQuote.slice(0, 3)).toEqual([]);
  });

  it.each(Object.keys(SPOT[id]))('spot-checks %s', (ref) => {
    expect(lookup(d, ref)).toBe(SPOT[id][ref]);
  });
});

// Deterministic PRNG (mulberry32) so failures are reproducible.
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STOP = new Set(
  'that this with from they them their there have shall will were which unto upon when your said what into also about then than those these thee thou thine hath doth after before because even every here over said says saith only should would could being been unto whom whose where while ye'.split(
    ' ',
  ),
);

/** Crude content-word stems: words of 4+ letters, first 4 letters, minus function words. */
function stems(text: string): Set<string> {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  return new Set(words.filter((w) => w.length >= 4 && !STOP.has(w)).map((w) => w.slice(0, 4)));
}

describe('parallel alignment across translations', () => {
  const rand = rng(20261128);
  const samples = Array.from({ length: 200 }, () => verseFromOrd(Math.floor(rand() * TOTAL_VERSES)));
  const texts = samples.map((r) =>
    IDS.map((id) => verseText(DATA[id], r.bookIndex, r.chapter, r.verse)),
  );

  it('is non-empty at the same coordinates', () => {
    const allPresent = texts.filter((t) => t.every((x) => x.length > 0)).length;
    expect(allPresent / samples.length).toBeGreaterThanOrEqual(0.99);
  });

  it.each([
    ['bsb', 'kjv'],
    ['bsb', 'web'],
    ['kjv', 'web'],
  ] as const)('%s and %s verses correspond', (a, b) => {
    const ia = IDS.indexOf(a);
    const ib = IDS.indexOf(b);
    let comparable = 0;
    let shared = 0;
    for (const t of texts) {
      if (!t[ia] || !t[ib]) continue;
      comparable++;
      const sb = stems(t[ib]);
      if ([...stems(t[ia])].some((w) => sb.has(w))) shared++;
    }
    expect(shared / comparable).toBeGreaterThanOrEqual(0.9);
  });

  it('agrees on known versification hot spots', () => {
    // Romans 16:25-27 doxology (WEB source numbers it Romans 14:24-26)
    for (const id of IDS) {
      expect(verseText(DATA[id], BOOK('ROM'), 16, 27)).toMatch(/wise/);
      expect(verseText(DATA[id], BOOK('ROM'), 14, 23)).toMatch(/faith/);
    }
    // Revelation 12:17 / 3 John 14 end the chapter the same way in all three
    for (const id of IDS) {
      expect(verseText(DATA[id], BOOK('3JN'), 1, 14)).toMatch(/face to face/);
      expect(verseText(DATA[id], BOOK('REV'), 12, 17)).toMatch(/dragon/);
    }
  });
});
