import { describe, expect, it } from 'vitest';
import { TOTAL_VERSES } from '@/lib/canon';
import { MILESTONES } from '@/lib/stats';
import {
  encouragement,
  formatFinishDate,
  formatPace,
  isBookFilter,
  matchesFilter,
  milestoneProgress,
  nextUnreadChapter,
  projection,
  splitPercent,
  streakLine,
} from './journey';

describe('encouragement', () => {
  it('always has something kind to say', () => {
    const lines = [
      encouragement(0, 0),
      encouragement(0.0005, 1),
      encouragement(0.005, 4),
      encouragement(0.03, 30),
      encouragement(0.08, 90),
      encouragement(0.2, 230),
      encouragement(0.4, 470),
      encouragement(0.6, 700),
      encouragement(0.8, 950),
      encouragement(0.95, 1130),
      encouragement(1, 1189),
    ];
    expect(new Set(lines).size).toBe(lines.length);
    for (const line of lines) {
      expect(line.length).toBeGreaterThan(10);
      expect(line).not.toMatch(/!|should|must|behind|only|just \d/i);
    }
    expect(encouragement(0, 0)).toMatch(/begin/);
    expect(encouragement(1, 1189)).toMatch(/Every chapter/);
  });
});

describe('formatPace', () => {
  it('speaks in days, weeks or months as fits', () => {
    expect(formatPace(0)).toBe('No pace yet');
    expect(formatPace(Number.NaN)).toBe('No pace yet');
    expect(formatPace(1)).toBe('1 chapter a day');
    expect(formatPace(1.04)).toBe('1 chapter a day');
    expect(formatPace(1.36)).toBe('1.4 chapters a day');
    expect(formatPace(3)).toBe('3 chapters a day');
    expect(formatPace(0.97)).toBe('1 chapter a day');
    expect(formatPace(0.5)).toBe('About 4 chapters a week');
    expect(formatPace(1 / 7)).toBe('About 1 chapter a week');
    expect(formatPace(2 / 30)).toBe('About 2 chapters a month');
    expect(formatPace(1 / 300)).toBe('Less than a chapter a month');
  });
});

describe('projection', () => {
  it('names the day when there is a pace', () => {
    const p = projection({ chaptersPerDay: 1.2, windowDays: 30, daysToFinish: 837, finishDay: '2029-03-14' }, false, 'en-GB');
    expect(p).toEqual({ kind: 'date', text: 'At this pace you will have read the whole Bible by 14 March 2029.' });
    expect(formatFinishDate('2029-03-14', 'en-US')).toBe('March 14, 2029');
  });
  it('is calm about no pace', () => {
    expect(projection({ chaptersPerDay: 0, windowDays: 0 }, false).kind).toBe('none');
    expect(projection({ chaptersPerDay: 0, windowDays: 0 }, false).text).toMatch(/a pace will appear/);
    expect(projection({ chaptersPerDay: 0, windowDays: 30 }, false).text).toMatch(/when you read again/);
  });
  it('does not name a date decades away', () => {
    const p = projection({ chaptersPerDay: 0.03, windowDays: 30, daysToFinish: 39000, finishDay: '2133-01-01' }, false);
    expect(p.kind).toBe('distant');
    expect(p.text).not.toMatch(/2133/);
  });
  it('celebrates completion quietly', () => {
    const p = projection({ chaptersPerDay: 2, windowDays: 30 }, true);
    expect(p.kind).toBe('done');
    expect(p.text).not.toMatch(/!/);
  });
});

describe('streakLine', () => {
  it('covers every state without guilt', () => {
    expect(streakLine({ current: 5, today: true, atRisk: false, totalDays: 9 })).toEqual({
      tone: 'kept',
      text: 'You have read today. 5 days and counting.',
    });
    expect(streakLine({ current: 1, today: true, atRisk: false, totalDays: 1 }).text).toMatch(/starts here/);
    const waiting = streakLine({ current: 9, today: false, atRisk: true, totalDays: 30 });
    expect(waiting.tone).toBe('waiting');
    expect(waiting.text).toBe("Today's reading will carry your 9-day streak forward.");
    expect(streakLine({ current: 0, today: false, atRisk: false, totalDays: 12 }).tone).toBe('fresh');
    expect(streakLine({ current: 0, today: false, atRisk: false, totalDays: 0 }).tone).toBe('none');
    for (const s of [waiting, streakLine({ current: 0, today: false, atRisk: false, totalDays: 12 })]) {
      expect(s.text).not.toMatch(/lose|lost|broke|miss|!/i);
    }
  });
});

describe('milestoneProgress', () => {
  it('points at the next portion of the Bible', () => {
    const start = milestoneProgress(0, 0);
    expect(start).toMatchObject({ target: 0.01, label: '1%', progress: 0, versesToGo: 312 });
    const mid = milestoneProgress(0.07, Math.round(0.07 * TOTAL_VERSES));
    expect(mid?.label).toBe('10%');
    expect(mid?.progress).toBeCloseTo(0.7, 2);
    expect(mid?.versesToGo).toBe(3111 - Math.round(0.07 * TOTAL_VERSES));
  });
  it('moves on the moment a milestone is reached and stops at the end', () => {
    for (const m of MILESTONES.slice(0, -1)) {
      const verses = Math.ceil(m * TOTAL_VERSES);
      const next = milestoneProgress(verses / TOTAL_VERSES, verses);
      expect(next?.target).toBeGreaterThan(m);
      expect(next?.versesToGo).toBeGreaterThan(0);
    }
    expect(milestoneProgress(1, TOTAL_VERSES)).toBeUndefined();
  });
});

describe('small helpers', () => {
  it('splits the percent sign off', () => {
    expect(splitPercent('12%')).toEqual({ value: '12', sign: '%' });
    expect(splitPercent('<0.1%')).toEqual({ value: '<0.1', sign: '%' });
    expect(splitPercent('n/a')).toEqual({ value: 'n/a', sign: '' });
  });
  it('filters books', () => {
    expect(matchesFilter('all', 0, 5)).toBe(true);
    expect(matchesFilter('progress', 0, 5)).toBe(false);
    expect(matchesFilter('progress', 2, 5)).toBe(true);
    expect(matchesFilter('progress', 5, 5)).toBe(false);
    expect(matchesFilter('unstarted', 0, 5)).toBe(true);
    expect(matchesFilter('unstarted', 1, 5)).toBe(false);
    expect(matchesFilter('complete', 5, 5)).toBe(true);
    expect(matchesFilter('complete', 4, 5)).toBe(false);
    expect(isBookFilter('progress')).toBe(true);
    expect(isBookFilter('nope')).toBe(false);
    expect(isBookFilter(null)).toBe(false);
  });
  it('offers the first unread chapter', () => {
    expect(nextUnreadChapter([true, true, false, true])).toBe(3);
    expect(nextUnreadChapter([false])).toBe(1);
    expect(nextUnreadChapter([true, true])).toBe(1);
    expect(nextUnreadChapter([])).toBe(1);
  });
});
