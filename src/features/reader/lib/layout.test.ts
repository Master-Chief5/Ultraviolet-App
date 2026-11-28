import { describe, expect, it } from 'vitest';
import { BOOKS, getBook } from '@/lib/canon';
import { isPoetry, paragraphs, splitLead, stanzaHeading, PSALM_119_STANZAS } from './layout';

describe('isPoetry', () => {
  it('sets the wisdom books and Lamentations as poetry', () => {
    const poetic = BOOKS.filter(isPoetry).map((b) => b.id);
    expect(poetic).toEqual(['JOB', 'PSA', 'PRO', 'ECC', 'SNG', 'LAM']);
  });
  it('keeps narrative, prophets and letters as prose', () => {
    for (const id of ['GEN', 'ISA', 'JER', 'JHN', 'ROM', 'REV']) expect(isPoetry(getBook(id)!)).toBe(false);
  });
});

const v = (n: number, text: string) => ({ n, text });
const sentence = (wordCount: number, end = '.') => `${Array.from({ length: wordCount }, (_, i) => `w${i}`).join(' ')}${end}`;

describe('paragraphs', () => {
  it('returns nothing for an empty chapter and one paragraph for a short one', () => {
    expect(paragraphs([])).toEqual([]);
    const short = [v(1, 'In the beginning.'), v(2, 'And it was so.')];
    expect(paragraphs(short)).toEqual([short]);
  });

  it('keeps every verse exactly once, in order', () => {
    const verses = Array.from({ length: 40 }, (_, i) => v(i + 1, sentence(18)));
    const flat = paragraphs(verses).flat();
    expect(flat).toEqual(verses);
  });

  it('breaks once a paragraph is long enough and the sentence has closed', () => {
    const verses = Array.from({ length: 12 }, (_, i) => v(i + 1, sentence(30)));
    const groups = paragraphs(verses, { minWords: 60, softWords: 115 });
    // 30 words a verse → four verses reach 120 ≥ 115
    expect(groups.map((g) => g.length)).toEqual([4, 4, 4]);
  });

  it('never breaks in the middle of a sentence', () => {
    const verses = [v(1, sentence(70, ',')), v(2, sentence(70, ',')), v(3, sentence(10)), v(4, sentence(10))];
    const groups = paragraphs(verses);
    expect(groups[0].map((x) => x.n)).toEqual([1, 2, 3]);
  });

  it('breaks early before a narrative opener', () => {
    const verses = [v(1, sentence(35)), v(2, sentence(35)), v(3, `Then ${sentence(20)}`), v(4, sentence(10))];
    const groups = paragraphs(verses);
    expect(groups.map((g) => g.map((x) => x.n))).toEqual([[1, 2], [3, 4]]);
  });

  it('does not break before an opener while the paragraph is still short', () => {
    const verses = [v(1, sentence(10)), v(2, `Then ${sentence(10)}`), v(3, `So ${sentence(10)}`)];
    expect(paragraphs(verses)).toHaveLength(1);
  });

  it('treats closing quotes after the full stop as a sentence end', () => {
    const verses = [v(1, `${sentence(70)}”`), v(2, `Then ${sentence(8)}`)];
    expect(paragraphs(verses)).toHaveLength(2);
  });
});

describe('splitLead', () => {
  it('splits a plain opening into cap, lead-in and rest', () => {
    const lead = splitLead('In the beginning God created the heavens and the earth.');
    expect(lead).toEqual({ open: '', cap: 'I', lead: 'n the beginning', rest: ' God created the heavens and the earth.' });
  });

  it('always reassembles to the original text', () => {
    const samples = [
      'In the beginning God created the heavens and the earth.',
      '“Comfort, comfort My people,” says your God.',
      'A Psalm of David. The LORD is my shepherd; I shall not want.',
      'I will extol You, my God and King.',
      'Paul, an apostle of Christ Jesus by the will of God,',
      'O LORD, our Lord, how majestic is Your name in all the earth!',
      'Therefore, since we have been justified through faith,',
    ];
    for (const text of samples) {
      const lead = splitLead(text)!;
      expect(lead.open + lead.cap + lead.lead + lead.rest).toBe(text);
      expect(lead.cap).toHaveLength(1);
    }
  });

  it('keeps opening quotation marks out of the cap', () => {
    const lead = splitLead('“Comfort, comfort My people,” says your God.')!;
    expect(lead.open).toBe('“');
    expect(lead.cap).toBe('C');
    // stops at the comma rather than cutting a clause
    expect(lead.lead).toBe('omfort,');
  });

  it('stops the lead-in at punctuation', () => {
    expect(splitLead('Paul, an apostle of Christ Jesus')!.lead).toBe('aul,');
    expect(splitLead('O LORD, our Lord, how majestic')!.lead).toBe(' LORD,');
  });

  it('handles a one-letter first word', () => {
    const lead = splitLead('I will extol You, my God and King.')!;
    expect(lead.cap).toBe('I');
    expect(lead.lead).toBe(' will extol');
  });

  it('limits the lead-in by words and characters', () => {
    expect(splitLead('Nebuchadnezzar king of Babylon came', 3, 18)!.lead).toBe('ebuchadnezzar king');
    expect(splitLead('And it came to pass in those days', 2)!.lead).toBe('nd it');
  });

  it('returns undefined when the text does not start with a letter', () => {
    expect(splitLead('')).toBeUndefined();
    expect(splitLead('144,000 were sealed')).toBeUndefined();
    expect(splitLead('— and so')).toBeUndefined();
  });
});

describe('stanzaHeading', () => {
  it('labels the 22 eight-verse stanzas of Psalm 119', () => {
    expect(PSALM_119_STANZAS).toHaveLength(22);
    expect(stanzaHeading('PSA', 119, 1)).toBe('Aleph');
    expect(stanzaHeading('PSA', 119, 9)).toBe('Beth');
    expect(stanzaHeading('PSA', 119, 169)).toBe('Taw');
    expect(stanzaHeading('PSA', 119, 2)).toBeUndefined();
    expect(stanzaHeading('PSA', 119, 176)).toBeUndefined();
  });
  it('has no headings elsewhere', () => {
    expect(stanzaHeading('PSA', 23, 1)).toBeUndefined();
    expect(stanzaHeading('JHN', 119, 1)).toBeUndefined();
  });
});
