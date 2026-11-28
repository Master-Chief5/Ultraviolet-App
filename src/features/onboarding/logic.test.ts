import { describe, expect, it } from 'vitest';
import {
  cleanName,
  draftName,
  greetingLine,
  keyIntent,
  NAME_MAX,
  nextStepId,
  normalizeTime,
  outcomeFromPermission,
  parseStoredStep,
  phaseForOutcome,
  prevStepId,
  reminderSupport,
  restoreErrorMessage,
  restoreMessage,
  rovingIndex,
  swipeIntent,
  timeOfDayPhrase,
  titleText,
  titleWords,
} from './logic';

const ctx = { field: false, choice: false, control: false, dialog: false };

describe('steps', () => {
  it('walks forward and back and resumes safely', () => {
    expect(nextStepId('title')).toBe('scope');
    expect(nextStepId('ready')).toBeUndefined();
    expect(prevStepId('title')).toBeUndefined();
    expect(prevStepId('translation')).toBe('name');
    expect(parseStoredStep('reminder')).toBe('reminder');
    expect(parseStoredStep('nonsense')).toBe('title');
    expect(parseStoredStep(null)).toBe('title');
  });
});

describe('titles', () => {
  it('keeps emphasis and spacing', () => {
    const words = titleWords([{ text: 'A reading, ' }, { text: 'drawn for you', em: true }, { text: ' each day.' }]);
    expect(words.map((w) => w.text)).toEqual(['A', 'reading,', 'drawn', 'for', 'you', 'each', 'day.']);
    expect(words.filter((w) => w.em).length).toBe(3);
    expect(words.at(-1)?.space).toBe(false);
    expect(words[1].space).toBe(true);
    expect(titleText([{ text: 'Read. Then ' }, { text: 'answer back.', em: true }])).toBe('Read. Then answer back.');
  });
});

describe('names', () => {
  it('tidies and caps', () => {
    expect(draftName('  Ana\n')).toBe('Ana ');
    expect(cleanName('  Ana   Maria ')).toBe('Ana Maria');
    expect(Array.from(draftName('x'.repeat(80))).length).toBe(NAME_MAX);
    expect(greetingLine('Good morning', ' Ana ')).toBe('Good morning, Ana.');
    expect(greetingLine('Good morning', '')).toBe('Good morning.');
  });
});

describe('times', () => {
  it('normalises clock times', () => {
    expect(normalizeTime('7:30')).toBe('07:30');
    expect(normalizeTime('21:05:00')).toBe('21:05');
    expect(normalizeTime('25:00')).toBe('07:30');
    expect(normalizeTime(undefined, '06:00')).toBe('06:00');
    expect(timeOfDayPhrase('05:30')).toBe('before the day begins');
    expect(timeOfDayPhrase('22:00')).toBe('before you sleep');
  });
});

describe('reminders', () => {
  it('chooses the right path', () => {
    expect(reminderSupport({ ios: true, standalone: false, hasNotification: false })).toBe('ios-install');
    expect(reminderSupport({ ios: true, standalone: true, hasNotification: true })).toBe('ready');
    expect(reminderSupport({ ios: false, standalone: false, hasNotification: false })).toBe('unsupported');
    expect(outcomeFromPermission('granted')).toBe('granted');
    expect(outcomeFromPermission('default')).toBe('dismissed');
    expect(outcomeFromPermission(undefined)).toBe('unsupported');
    expect(phaseForOutcome('granted')).toBeUndefined();
    expect(phaseForOutcome('denied')).toBe('denied');
  });
});

describe('keys and swipes', () => {
  it('maps keys to intents', () => {
    expect(keyIntent({ key: 'Enter' }, ctx)).toBe('primary');
    expect(keyIntent({ key: 'Enter' }, { ...ctx, control: true })).toBeUndefined();
    expect(keyIntent({ key: 'Enter' }, { ...ctx, choice: true })).toBe('primary');
    expect(keyIntent({ key: 'ArrowRight' }, ctx)).toBe('next');
    expect(keyIntent({ key: 'ArrowRight' }, { ...ctx, choice: true })).toBeUndefined();
    expect(keyIntent({ key: 'ArrowLeft' }, { ...ctx, field: true })).toBeUndefined();
    expect(keyIntent({ key: 'Escape' }, { ...ctx, field: true })).toBe('blur');
    expect(keyIntent({ key: 'Escape' }, ctx)).toBe('back');
    expect(keyIntent({ key: 'Escape' }, { ...ctx, dialog: true })).toBeUndefined();
    expect(keyIntent({ key: 'ArrowRight', metaKey: true }, ctx)).toBeUndefined();
  });
  it('recognises deliberate horizontal swipes only', () => {
    expect(swipeIntent(-120, 10, 300)).toBe('next');
    expect(swipeIntent(120, 10, 300)).toBe('back');
    expect(swipeIntent(-30, 0, 200)).toBeUndefined();
    expect(swipeIntent(-120, 100, 300)).toBeUndefined();
    expect(swipeIntent(-120, 0, 2000)).toBeUndefined();
  });
  it('roves through choices with wrap', () => {
    expect(rovingIndex('ArrowDown', 2, 3)).toBe(0);
    expect(rovingIndex('ArrowUp', 0, 3)).toBe(2);
    expect(rovingIndex('End', 0, 9)).toBe(8);
    expect(rovingIndex('a', 0, 3)).toBeUndefined();
  });
});

describe('restore copy', () => {
  it('is kind', () => {
    expect(restoreMessage({ chapters: 1, entries: 2 })).toBe('Welcome back. 1 chapter and 2 reflections restored.');
    expect(restoreMessage({ chapters: 0, entries: 0 })).toBe('Welcome back. Your backup is restored.');
    expect(restoreErrorMessage(new Error('Not a Selah backup.'))).toMatch(/^Not a Selah backup\. Nothing was changed/);
  });
});
