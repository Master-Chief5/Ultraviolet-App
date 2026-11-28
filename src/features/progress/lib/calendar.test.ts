import { describe, expect, it } from 'vitest';
import { addDays, diffDays, parseDayKey } from '@/lib/dates';
import {
  buildCalendar,
  cellPosition,
  dayLabel,
  intensity,
  isMoveKey,
  monthLabels,
  moveDay,
  sessionsByDay,
  startOfWeek,
  weekdayNames,
} from './calendar';

// Saturday 28 November 2026
const TODAY = '2026-11-28';

describe('intensity', () => {
  it('steps one chapter at a time and tops out at four', () => {
    expect([0, 1, 2, 3, 4, 9].map(intensity)).toEqual([0, 1, 2, 3, 4, 4]);
    expect(intensity(-2)).toBe(0);
    expect(intensity(Number.NaN)).toBe(0);
  });
});

describe('startOfWeek', () => {
  it('finds Monday and Sunday starts', () => {
    expect(startOfWeek(TODAY, 1)).toBe('2026-11-23');
    expect(startOfWeek(TODAY, 0)).toBe('2026-11-22');
    expect(startOfWeek('2026-11-23', 1)).toBe('2026-11-23');
    expect(startOfWeek('2026-11-22', 1)).toBe('2026-11-16');
  });
});

describe('buildCalendar', () => {
  const counts = new Map([
    [TODAY, 2],
    ['2026-11-24', 3],
    ['2026-11-01', 7],
    ['2025-01-01', 5], // outside the window
  ]);
  const cal = buildCalendar(counts, { today: TODAY, weeks: 18, weekStart: 1, locale: 'en-GB' });

  it('builds whole weeks ending with the week that holds today', () => {
    expect(cal.weeks).toHaveLength(18);
    expect(cal.weeks.every((w) => w.days.length === 7)).toBe(true);
    expect(cal.end).toBe(TODAY);
    expect(cal.start).toBe(addDays('2026-11-23', -17 * 7));
    expect(parseDayKey(cal.start).getDay()).toBe(1);
    const last = cal.weeks[17];
    expect(last.days[0]?.day).toBe('2026-11-23');
    expect(last.days[5]).toMatchObject({ day: TODAY, today: true, count: 2, level: 2 });
  });

  it('leaves days that have not happened yet empty', () => {
    expect(cal.weeks[17].days[6]).toBeNull();
    const cells = cal.weeks.flatMap((w) => w.days).filter((c) => c !== null);
    expect(cells).toHaveLength(18 * 7 - 1);
    expect(cells.filter((c) => c.today)).toHaveLength(1);
    expect(cells.every((c) => c.day <= TODAY)).toBe(true);
  });

  it('lists every day once, in order', () => {
    const days = cal.weeks.flatMap((w) => w.days).flatMap((c) => (c ? [c.day] : []));
    for (let i = 1; i < days.length; i++) expect(diffDays(days[i - 1], days[i])).toBe(1);
  });

  it('counts only what falls inside the window', () => {
    expect(cal.activeDays).toBe(3);
    expect(cal.chapters).toBe(12);
    const first = cal.weeks.flatMap((w) => w.days).find((c) => c?.day === '2026-11-01');
    expect(first).toMatchObject({ count: 7, level: 4, today: false });
  });

  it('respects a Sunday start', () => {
    const sun = buildCalendar(counts, { today: TODAY, weeks: 4, weekStart: 0, locale: 'en-US' });
    expect(sun.weeks[3].days[0]?.day).toBe('2026-11-22');
    expect(sun.weeks[3].days[6]).toMatchObject({ day: TODAY, today: true });
    expect(sun.weekdays[0]).toBe('Sun');
  });

  it('defaults to a full year of Monday-first weeks', () => {
    const year = buildCalendar(new Map(), { today: TODAY });
    expect(year.weeks).toHaveLength(53);
    expect(year.activeDays).toBe(0);
    expect(parseDayKey(year.start).getDay()).toBe(1);
  });

  it('handles today being the last row of its week', () => {
    const sunday = buildCalendar(new Map(), { today: '2026-11-29', weeks: 2, weekStart: 1 });
    expect(sunday.weeks[1].days.every((c) => c !== null)).toBe(true);
    expect(sunday.weeks[1].days[6]?.today).toBe(true);
  });
});

describe('monthLabels', () => {
  it('labels the first column of each month', () => {
    const cal = buildCalendar(new Map(), { today: TODAY, weeks: 18, weekStart: 1, locale: 'en-GB' });
    const labels = cal.months.map((m) => m.label);
    expect(labels.slice(-2)).toEqual(['Oct', 'Nov']);
    expect(cal.weeks[cal.months[cal.months.length - 1].week].days[0]?.day).toBe('2026-11-02');
    for (const m of cal.months) {
      const top = cal.weeks[m.week].days[0];
      expect(top).not.toBeNull();
      // the column before it starts in a different month
      if (m.week > 0) {
        const before = cal.weeks[m.week - 1].days[0];
        expect(parseDayKey(before!.day).getMonth()).not.toBe(parseDayKey(top!.day).getMonth());
      }
    }
  });

  it('never puts two labels closer than three columns at the left edge', () => {
    for (let back = 0; back < 40; back++) {
      const today = addDays(TODAY, -back);
      const cal = buildCalendar(new Map(), { today, weeks: 18, locale: 'en-GB' });
      for (let i = 1; i < cal.months.length; i++) {
        expect(cal.months[i].week - cal.months[i - 1].week).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('returns nothing for an empty grid', () => {
    expect(monthLabels([])).toEqual([]);
  });
});

describe('weekdayNames', () => {
  it('rotates to the first day of the week', () => {
    expect(weekdayNames(1, 'en-GB')).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(weekdayNames(0, 'en-US')[0]).toBe('Sun');
  });
});

describe('dayLabel', () => {
  it('reads naturally for none, one and many', () => {
    expect(dayLabel(3, '2026-11-24', TODAY, 'en-GB')).toBe('3 chapters on Tuesday 24 November');
    expect(dayLabel(1, '2026-11-24', TODAY, 'en-GB')).toBe('1 chapter on Tuesday 24 November');
    expect(dayLabel(0, '2026-11-24', TODAY, 'en-GB')).toBe('No reading on Tuesday 24 November');
  });
  it('marks today and adds the year for other years', () => {
    expect(dayLabel(2, TODAY, TODAY, 'en-GB')).toBe('2 chapters on Saturday 28 November, today');
    expect(dayLabel(1, '2025-12-31', TODAY, 'en-GB')).toMatch(/^1 chapter on Wednesday,? 31 December 2025$/);
  });
});

describe('moveDay', () => {
  const start = '2026-07-27';
  it('moves by day and by week', () => {
    expect(moveDay('2026-11-24', 'ArrowUp', start, TODAY)).toBe('2026-11-23');
    expect(moveDay('2026-11-24', 'ArrowDown', start, TODAY)).toBe('2026-11-25');
    expect(moveDay('2026-11-24', 'ArrowLeft', start, TODAY)).toBe('2026-11-17');
    expect(moveDay('2026-11-17', 'ArrowRight', start, TODAY)).toBe('2026-11-24');
    expect(moveDay('2026-11-24', 'PageUp', start, TODAY)).toBe('2026-10-27');
  });
  it('clamps to the days that exist', () => {
    expect(moveDay(TODAY, 'ArrowDown', start, TODAY)).toBe(TODAY);
    expect(moveDay('2026-11-25', 'ArrowRight', start, TODAY)).toBe(TODAY);
    expect(moveDay(start, 'ArrowLeft', start, TODAY)).toBe(start);
    expect(moveDay('2026-11-24', 'Home', start, TODAY)).toBe(start);
    expect(moveDay('2026-11-24', 'End', start, TODAY)).toBe(TODAY);
  });
  it('recognises its keys', () => {
    expect(isMoveKey('ArrowLeft')).toBe(true);
    expect(isMoveKey('Enter')).toBe(false);
    expect(isMoveKey('toString')).toBe(false);
  });
});

describe('cellPosition', () => {
  it('maps a day to its column and row', () => {
    const cal = buildCalendar(new Map(), { today: TODAY, weeks: 18, weekStart: 1 });
    expect(cellPosition(TODAY, cal.start)).toEqual({ week: 17, row: 5 });
    expect(cellPosition(cal.start, cal.start)).toEqual({ week: 0, row: 0 });
    const pos = cellPosition('2026-11-01', cal.start);
    expect(cal.weeks[pos.week].days[pos.row]?.day).toBe('2026-11-01');
  });
});

describe('sessionsByDay', () => {
  it('groups real sittings by day in time order and skips manual ticks', () => {
    const log = [
      { key: 'ROM.8', day: '2026-11-24', at: '2026-11-24T19:00:00.000Z', source: 'reader' },
      { key: 'PSA.27', day: '2026-11-24', at: '2026-11-24T07:00:00.000Z', source: 'daily' },
      { key: 'GEN.1', day: '2026-11-24', at: '2026-11-24T08:00:00.000Z', source: 'manual' },
      { key: 'JHN.1', day: '2026-11-25', at: '2026-11-25T07:00:00.000Z', source: 'daily' },
    ];
    const map = sessionsByDay(log);
    expect(map.get('2026-11-24')?.map((e) => e.key)).toEqual(['PSA.27', 'ROM.8']);
    expect(map.get('2026-11-25')).toHaveLength(1);
    expect(map.size).toBe(2);
  });
});
