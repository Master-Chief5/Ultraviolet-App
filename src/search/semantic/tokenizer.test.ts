import { describe, expect, it } from 'vitest';
import { WordPieceTokenizer } from './tokenizer';
import { PACK_DIR, readJson } from './__fixtures__/load-pack';

type Case = [text: string, ids: number[]];
interface ParityFixture {
  reference: string;
  groups: { edge: Case[]; queries: Case[]; verses: Case[] };
}

const vocab = readJson<string[]>(new URL('vocab.json', PACK_DIR));
const fixture = readJson<ParityFixture>(
  new URL('./__fixtures__/tokenizer-parity.json', import.meta.url),
);
const tok = new WordPieceTokenizer(vocab);
const id = (token: string): number => vocab.indexOf(token);

describe('WordPieceTokenizer parity with Hugging Face tokenizers', () => {
  it('has a broad fixture', () => {
    const { edge, queries, verses } = fixture.groups;
    expect(edge.length).toBeGreaterThanOrEqual(250);
    expect(queries.length).toBeGreaterThanOrEqual(150);
    expect(verses.length).toBeGreaterThanOrEqual(300);
    expect(edge.length + queries.length + verses.length).toBeGreaterThanOrEqual(600);
    // the fixture exercises the non-trivial paths
    const all = [...edge, ...queries, ...verses];
    expect(all.some(([t]) => /[^\x00-\x7f]/.test(t))).toBe(true);
    expect(all.some(([, ids]) => ids.length === 0)).toBe(true);
    expect(all.some(([, ids]) => ids.length > 60)).toBe(true);
  });

  for (const group of ['edge', 'queries', 'verses'] as const) {
    it(`produces identical ids for every "${group}" string`, () => {
      const wrong: Array<{ text: string; expected: number[]; got: number[] }> = [];
      for (const [text, expected] of fixture.groups[group]) {
        const got = tok.encode(text);
        if (got.length !== expected.length || got.some((v, i) => v !== expected[i]))
          wrong.push({ text, expected, got });
      }
      expect(wrong).toEqual([]);
    });
  }

  it('is deterministic and does not keep state between calls', () => {
    const [text, expected] = fixture.groups.verses[0];
    expect(tok.encode(text)).toEqual(expected);
    tok.encode('[CLS] something else entirely [SEP]');
    expect(tok.encode(text)).toEqual(expected);
  });
});

describe('WordPieceTokenizer behaviour', () => {
  it('lower-cases, strips accents and isolates punctuation', () => {
    expect(tok.words('Café—“Selah”')).toEqual(['cafe', '—', '“', 'selah', '”']);
    expect(tok.words("God's LORD")).toEqual(['god', "'", 's', 'lord']);
    expect(tok.words('  John\t3:16\n')).toEqual(['john', '3', ':', '16']);
    expect(tok.words('ΌΣΟΣ')).toEqual(['οσοσ']); // no context-sensitive final sigma
    expect(tok.words('神愛world')).toEqual(['神', '愛', 'world']);
    expect(tok.words('zero​width soft­hyphen')).toEqual(['zerowidth', 'softhyphen']);
  });

  it('splits words greedily into the longest known pieces', () => {
    expect(tok.encode('anxiety and worry')).toEqual([id('anxiety'), id('and'), id('worry')]);
    const pieces = tok.encode('lovingkindness').map((i) => vocab[i]);
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces[0].startsWith('##')).toBe(false);
    expect(pieces.slice(1).every((p) => p.startsWith('##'))).toBe(true);
    expect(pieces.map((p) => p.replace(/^##/, '')).join('')).toBe('lovingkindness');
  });

  it('drops unknown words like model2vec, or keeps [UNK] on request', () => {
    expect(tok.unkId).toBe(id('[UNK]'));
    expect(tok.encode('')).toEqual([]);
    expect(tok.encode(' \n\t ')).toEqual([]);
    expect(tok.encode('🙏')).toEqual([]);
    expect(tok.encode('grace 🙏 peace')).toEqual([id('grace'), id('peace')]);
    expect(tok.encode('a'.repeat(101))).toEqual([]);
    expect(tok.encode('a'.repeat(100)).length).toBeGreaterThan(0);
    const keep = new WordPieceTokenizer(vocab, { keepUnknown: true });
    expect(keep.encode('grace 🙏 peace')).toEqual([id('grace'), id('[UNK]'), id('peace')]);
    expect(keep.encode('a'.repeat(101))).toEqual([id('[UNK]')]);
  });

  it('matches special tokens literally and case-sensitively', () => {
    expect(tok.encode('[CLS] grace [SEP]')).toEqual([id('[CLS]'), id('grace'), id('[SEP]')]);
    expect(tok.encode('[UNK] grace')).toEqual([id('grace')]);
    expect(tok.encode('[sep]')).toEqual([id('['), id('sep'), id(']')]);
    const plain = new WordPieceTokenizer(vocab, { specialTokens: [] });
    expect(plain.encode('[SEP]')).toEqual([id('['), id('sep'), id(']')]);
  });

  it('honours the normaliser switches', () => {
    const cased = new WordPieceTokenizer(vocab, { lowercase: false });
    expect(cased.words('Café LORD')).toEqual(['Café', 'LORD']);
    const accents = new WordPieceTokenizer(vocab, { stripAccents: false });
    expect(accents.words('Café LORD')).toEqual(['café', 'lord']);
    const stripOnly = new WordPieceTokenizer(vocab, { lowercase: false, stripAccents: true });
    expect(stripOnly.words('Café LORD')).toEqual(['Cafe', 'LORD']);
    const noCjk = new WordPieceTokenizer(vocab, { handleChineseChars: false });
    expect(noCjk.words('神愛world')).toEqual(['神愛world']);
    const raw = new WordPieceTokenizer(vocab, { cleanText: false });
    expect(raw.words('a\u0001b c')).toEqual(['a\u0001b', 'c']);
    expect(raw.words('a\u000bb c')).toEqual(['a', 'b', 'c']);
  });

  it('survives malformed UTF-16', () => {
    expect(tok.words('gra\ud800ce')).toEqual(['grace']);
    expect(tok.encode('\udc00\ud83d')).toEqual([]);
  });
});
