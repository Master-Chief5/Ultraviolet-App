import { describe, expect, it } from 'vitest';
import {
  appendDictation,
  composePiece,
  insertDictation,
  normalizeChunk,
  splitCommands,
} from './transcript';

/** Feed a sequence of final results the way the composer does: each lands at the caret the last one left. */
function dictate(chunks: string[], start = ''): string {
  let text = start;
  let caret = start.length;
  for (const c of chunks) {
    const r = insertDictation(text, caret, caret, c);
    text = r.text;
    caret = r.caret;
  }
  return text;
}

describe('normalizeChunk', () => {
  it('collapses the padding engines add', () => {
    expect(normalizeChunk('  hello   there \n friend ')).toBe('hello there friend');
    expect(normalizeChunk('   ')).toBe('');
  });
});

describe('composePiece — spacing and capitals', () => {
  it('capitalises at the very start', () => {
    expect(composePiece('', 'what stood out today')).toBe('What stood out today');
  });

  it('joins with one space mid-sentence', () => {
    expect(composePiece('What stood out', 'was grace')).toBe(' was grace');
    expect(composePiece('What stood out ', 'was grace')).toBe('was grace');
  });

  it('capitalises after a sentence ends, including inside quotes', () => {
    expect(composePiece('It is finished.', 'that is all')).toBe(' That is all');
    expect(composePiece('He said "follow me."', 'and they did')).toBe(' And they did');
    expect(composePiece('Really?', 'yes')).toBe(' Yes');
    expect(composePiece('First thought.\n\n', 'second thought')).toBe('Second thought');
    expect(composePiece('A list\n', 'next line')).toBe('Next line');
  });

  it('attaches punctuation the engine supplies without a space', () => {
    expect(composePiece('grace', ', and peace')).toBe(', and peace');
    expect(composePiece('grace', '.')).toBe('.');
  });

  it('does not put a space after an opening bracket or quote', () => {
    expect(composePiece('He said “', 'come and see')).toBe('come and see');
    expect(composePiece('grace (', 'undeserved')).toBe('undeserved');
  });

  it('un-capitalises soft words an engine capitalised mid-sentence', () => {
    expect(composePiece('I was thinking', 'The whole time')).toBe(' the whole time');
    expect(composePiece('I was thinking', 'And then it changed')).toBe(' and then it changed');
  });

  it('keeps capitals that are probably meant', () => {
    expect(composePiece('and then', 'I prayed')).toBe(' I prayed');
    expect(composePiece('I asked', 'God for help')).toBe(' God for help');
    expect(composePiece('I trust', 'Him')).toBe(' Him');
    expect(composePiece('reading', 'Romans eight')).toBe(' Romans eight');
    expect(composePiece('the letters', 'USA')).toBe(' USA');
  });

  it('leaves text without case alone', () => {
    expect(composePiece('', '3 things I noticed')).toBe('3 things I noticed');
    expect(composePiece('', '감사합니다')).toBe('감사합니다');
  });

  it('returns nothing for an empty chunk', () => {
    expect(composePiece('abc', '   ')).toBe('');
  });
});

describe('insertDictation', () => {
  it('appends to empty text', () => {
    expect(appendDictation('', 'hello world')).toEqual({ text: 'Hello world', caret: 11 });
  });

  it('builds sentences across several results without doubling spaces', () => {
    expect(dictate(['what stood out', ' was the single-mindedness of it', 'one thing I ask'])).toBe(
      'What stood out was the single-mindedness of it one thing I ask',
    );
  });

  it('inserts at the caret in the middle and keeps the words apart', () => {
    const text = 'Hello world';
    const r = insertDictation(text, 6, 6, 'big wide');
    expect(r.text).toBe('Hello big wide world');
    expect(r.caret).toBe('Hello big wide'.length);
    // the next result continues from the caret
    const r2 = insertDictation(r.text, r.caret, r.caret, 'open');
    expect(r2.text).toBe('Hello big wide open world');
  });

  it('does not add a space before following punctuation', () => {
    const r = insertDictation('I am, grateful.', 4, 4, 'truly');
    expect(r.text).toBe('I am truly, grateful.');
  });

  it('replaces a selection', () => {
    const r = insertDictation('I feel heavy today', 7, 12, 'hopeful');
    expect(r.text).toBe('I feel hopeful today');
    expect(r.caret).toBe('I feel hopeful'.length);
  });

  it('tolerates reversed or out-of-range selections', () => {
    expect(insertDictation('abc', 99, 50, 'def').text).toBe('abc def');
    expect(insertDictation('abc', 2, 0, 'x').text).toBe('X c');
    expect(insertDictation('abc', -4, -4, 'x').text).toBe('X abc');
  });

  it('ignores empty results', () => {
    expect(insertDictation('abc', 3, 3, '   ')).toEqual({ text: 'abc', caret: 3 });
  });

  it('never clobbers what was typed around the caret', () => {
    // user typed "Lord, " then dictated, then typed " Amen." and dictation resumed at the end
    let text = 'Lord, ';
    let r = insertDictation(text, text.length, text.length, 'thank you for today');
    text = `${r.text} Amen.`;
    r = insertDictation(text, text.length, text.length, 'one more thing');
    expect(r.text).toBe('Lord, thank you for today Amen. One more thing');
  });
});

describe('spoken commands', () => {
  it('starts a paragraph when "new paragraph" is its own result', () => {
    expect(
      dictate(['it is not conditional', 'new paragraph', 'therefore there is now no condemnation']),
    ).toBe('It is not conditional\n\nTherefore there is now no condemnation');
  });

  it('handles "new paragraph" spoken in the middle of a run', () => {
    expect(dictate(['that was it new paragraph and then I prayed'])).toBe(
      'That was it\n\nAnd then I prayed',
    );
    expect(dictate(['That was it. New paragraph. And then I prayed.'])).toBe(
      'That was it.\n\nAnd then I prayed.',
    );
  });

  it('starts a line when "new line" is its own result', () => {
    expect(dictate(['bread', 'New line.', 'wine'])).toBe('Bread\nWine');
  });

  it('does not stack blank lines when asked twice, and never opens with one', () => {
    expect(dictate(['one', 'new paragraph', 'new paragraph', 'two'])).toBe('One\n\nTwo');
    expect(dictate(['new paragraph', 'first words'])).toBe('First words');
  });

  it('turns lone punctuation words into marks', () => {
    expect(dictate(['it is finished', 'period', 'what does that mean', 'question mark'])).toBe(
      'It is finished. What does that mean?',
    );
    expect(dictate(['grace', 'comma', 'and peace', 'full stop'])).toBe('Grace, and peace.');
  });

  it('does not punctuate twice or punctuate nothing', () => {
    expect(dictate(['done.', 'period'])).toBe('Done.');
    expect(dictate(['period'])).toBe('');
  });

  it('leaves normal speech alone', () => {
    expect(dictate(['for a long period of time I doubted'])).toBe(
      'For a long period of time I doubted',
    );
    expect(dictate(['God drew a new line in the sand'])).toBe('God drew a new line in the sand');
    expect(dictate(['it felt like a new paragraph in my life'])).toBe(
      'It felt like a new paragraph in my life',
    );
    expect(dictate(['there is a comma where I expected a full stop'])).toBe(
      'There is a comma where I expected a full stop',
    );
    expect(dictate(['I have a question mark over all of this'])).toBe(
      'I have a question mark over all of this',
    );
  });

  it('splitCommands reports the pieces', () => {
    expect(splitCommands('first thought, new paragraph. second thought')).toEqual([
      { type: 'text', value: 'first thought' },
      { type: 'break', value: 'paragraph' },
      { type: 'text', value: 'second thought' },
    ]);
    expect(splitCommands(' New Line ')).toEqual([{ type: 'break', value: 'line' }]);
    expect(splitCommands('')).toEqual([]);
  });
});
