/**
 * "The year in light" — pure maths for the activity heat-map: weeks as columns, days as rows.
 * No React, no stores: everything here takes plain data so it can be unit-tested.
 */
import { addDays, diffDays, parseDayKey, type DayKey } from '@/lib/dates';

/** 0 = nothing read … 4 = four or more chapters that day. */
export type Intensity = 0 | 1 | 2 | 3 | 4;

/** 0 = Sunday … 6 = Saturday (the same numbering as Date#getDay). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface CalendarCell {
  day: DayKey;
  /** Chapters read in a real sitting that day */
  count: number;
  level: Intensity;
  today: boolean;
}

export interface CalendarWeek {
  /** 0 = oldest week shown */
  index: number;
  /** Always 7 entries, top row = the first day of the week. `null` = a day that has not happened yet. */
  days: Array<CalendarCell | null>;
}

export interface MonthLabel {
  /** Column (week index) the label sits above */
  week: number;
  label: string;
}

export interface Calendar {
  weeks: CalendarWeek[];
  months: MonthLabel[];
  /** Seven short weekday names in row order */
  weekdays: string[];
  /** First day shown */
  start: DayKey;
  /** Last day shown (today) */
  end: DayKey;
  /** Days with at least one reading inside the window */
  activeDays: number;
  /** Chapters read inside the window */
  chapters: number;
}

export interface CalendarOptions {
  today: DayKey;
  /** Columns to build (default 53 — a full year ending this week) */
  weeks?: number;
  /** First row of the grid (default Monday) */
  weekStart?: Weekday;
  /** BCP-47 locale for month / weekday names (default: the device's) */
  locale?: string;
}

/** A warm five-step scale: most days are one to three chapters, so steps are single chapters. */
export function intensity(count: number): Intensity {
  if (!Number.isFinite(count) || count <= 0) return 0;
  return Math.min(4, Math.floor(count)) as Intensity;
}

/** The first day of the week containing `day`. */
export function startOfWeek(day: DayKey, weekStart: Weekday = 1): DayKey {
  const dow = parseDayKey(day).getDay();
  return addDays(day, -((dow - weekStart + 7) % 7));
}

/** Build the grid: `weeks` columns ending with the week that contains today. */
export function buildCalendar(counts: ReadonlyMap<DayKey, number>, opts: CalendarOptions): Calendar {
  const { today, locale } = opts;
  const weekStart = opts.weekStart ?? 1;
  const total = Math.max(1, Math.floor(opts.weeks ?? 53));
  const start = addDays(startOfWeek(today, weekStart), -(total - 1) * 7);

  const weeks: CalendarWeek[] = [];
  let activeDays = 0;
  let chapters = 0;
  let cursor = start;
  for (let w = 0; w < total; w++) {
    const days: Array<CalendarCell | null> = [];
    for (let d = 0; d < 7; d++) {
      if (cursor > today) {
        days.push(null);
      } else {
        const count = counts.get(cursor) ?? 0;
        if (count > 0) {
          activeDays++;
          chapters += count;
        }
        days.push({ day: cursor, count, level: intensity(count), today: cursor === today });
      }
      cursor = addDays(cursor, 1);
    }
    weeks.push({ index: w, days });
  }

  return {
    weeks,
    months: monthLabels(weeks, locale),
    weekdays: weekdayNames(weekStart, locale),
    start,
    end: today,
    activeDays,
    chapters,
  };
}

/**
 * A month name above the first column whose top day falls in that month. The very first column
 * only gets a label when there is room before the next one, so two names never collide.
 */
export function monthLabels(weeks: readonly CalendarWeek[], locale?: string, minGap = 3): MonthLabel[] {
  const fmt = new Intl.DateTimeFormat(locale, { month: 'short' });
  const out: MonthLabel[] = [];
  let prevMonth = -1;
  weeks.forEach((week, w) => {
    const first = week.days[0];
    if (!first) return;
    const date = parseDayKey(first.day);
    const month = date.getFullYear() * 12 + date.getMonth();
    if (month !== prevMonth) {
      out.push({ week: w, label: fmt.format(date) });
      prevMonth = month;
    }
  });
  if (out.length > 1 && out[1].week - out[0].week < minGap) out.shift();
  return out;
}

/** Seven short weekday names ("Mon" …) starting from `weekStart`. */
export function weekdayNames(weekStart: Weekday = 1, locale?: string): string[] {
  const fmt = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  // 2023-01-01 was a Sunday
  return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(2023, 0, 1 + ((weekStart + i) % 7), 12)));
}

/** The device's first day of the week (Sunday in the US, Monday in most other places). */
export function localeWeekStart(locale?: string): Weekday {
  try {
    const tag = locale ?? new Intl.DateTimeFormat().resolvedOptions().locale;
    const loc = new Intl.Locale(tag) as Intl.Locale & {
      weekInfo?: { firstDay?: number };
      getWeekInfo?: () => { firstDay?: number };
    };
    const first = (loc.getWeekInfo?.() ?? loc.weekInfo)?.firstDay;
    if (typeof first === 'number' && first >= 1 && first <= 7) return (first % 7) as Weekday;
  } catch {
    /* fall through */
  }
  return 1;
}

const dayFormats = new Map<string, Intl.DateTimeFormat>();

/** "Tuesday 24 November" in the device's own order; the year is added when it is not `today`'s year. */
export function formatDayName(day: DayKey, today?: DayKey, locale?: string): string {
  const date = parseDayKey(day);
  const sameYear = !today || parseDayKey(today).getFullYear() === date.getFullYear();
  // Formatters are cached: the heat-map labels a whole year of days at once.
  const key = `${locale ?? ''}|${sameYear}`;
  let fmt = dayFormats.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) });
    dayFormats.set(key, fmt);
  }
  return fmt.format(date);
}

/** Accessible name of one day: "3 chapters on Tuesday 24 November". */
export function dayLabel(count: number, day: DayKey, today?: DayKey, locale?: string): string {
  const name = formatDayName(day, today, locale);
  const suffix = today && day === today ? ', today' : '';
  if (count <= 0) return `No reading on ${name}${suffix}`;
  return `${count} ${count === 1 ? 'chapter' : 'chapters'} on ${name}${suffix}`;
}

export type MoveKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End' | 'PageUp' | 'PageDown';

const MOVES: Record<MoveKey, number | 'start' | 'end'> = {
  ArrowLeft: -7,
  ArrowRight: 7,
  ArrowUp: -1,
  ArrowDown: 1,
  PageUp: -28,
  PageDown: 28,
  Home: 'start',
  End: 'end',
};

export function isMoveKey(key: string): key is MoveKey {
  return Object.prototype.hasOwnProperty.call(MOVES, key);
}

/** Arrow-key movement across the grid (columns are weeks), clamped to the days that exist. */
export function moveDay(day: DayKey, key: MoveKey, start: DayKey, end: DayKey): DayKey {
  const step = MOVES[key];
  if (step === 'start') return start;
  if (step === 'end') return end;
  const next = addDays(day, step);
  if (next < start) return start;
  if (next > end) return end;
  return next;
}

/** Column and row of a day inside a calendar starting at `start` (a week boundary). */
export function cellPosition(day: DayKey, start: DayKey): { week: number; row: number } {
  const n = diffDays(start, day);
  return { week: Math.floor(n / 7), row: ((n % 7) + 7) % 7 };
}

/** Group reading sessions by local day, oldest first within a day. Manual tick-offs are left out. */
export function sessionsByDay<E extends { day: DayKey; at: string; source: string }>(log: readonly E[]): Map<DayKey, E[]> {
  const map = new Map<DayKey, E[]>();
  for (const e of log) {
    if (e.source === 'manual') continue;
    const list = map.get(e.day);
    if (list) list.push(e);
    else map.set(e.day, [e]);
  }
  for (const list of map.values()) list.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  return map;
}
