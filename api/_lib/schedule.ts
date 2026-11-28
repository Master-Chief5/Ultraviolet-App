/**
 * Pure reminder decision: given an instant and a stored subscription, is a reminder due, and which?
 * All "day" values are calendar days in the subscriber's own zone (prefs.tz), never UTC.
 */
import {
  LATE_WINDOW_MIN,
  LATEST_START_MIN,
  NUDGE_GAP_MIN,
  NUDGE_START_MIN,
} from './constants.js';
import type { ReminderKind, SubscriptionRecord } from './types.js';

export interface LocalClock {
  /** YYYY-MM-DD in the zone. */
  day: string;
  /** Minutes since local midnight, 0–1439. */
  minutes: number;
  /** The zone actually used ('UTC' when the requested one was invalid). */
  tz: string;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(tz: string): Intl.DateTimeFormat | null {
  const cached = formatters.get(tz);
  if (cached) return cached;
  try {
    const f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    if (formatters.size > 500) formatters.clear();
    formatters.set(tz, f);
    return f;
  } catch {
    return null;
  }
}

/** True when the runtime knows this IANA zone. */
export function isKnownTimeZone(tz: string): boolean {
  return formatterFor(tz) !== null;
}

/** Local calendar day and minutes-of-day for `now` in `tz` (invalid zones fall back to UTC). */
export function localClock(now: Date, tz: string): LocalClock {
  let zone = tz;
  let f = formatterFor(zone);
  if (!f) {
    zone = 'UTC';
    f = formatterFor(zone)!;
  }
  const parts: Record<string, string> = {};
  for (const p of f.formatToParts(now)) parts[p.type] = p.value;
  const hour = Number(parts.hour) % 24; // some engines print 24 at midnight
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: hour * 60 + Number(parts.minute),
    tz: zone,
  };
}

/** "HH:MM" → minutes since midnight (null when malformed). */
export function parseTime(time: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Calendar arithmetic on YYYY-MM-DD strings. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

/** Minutes from the morning reminder's nominal time to the start of its window. */
export function windowStart(prefsTime: string): number {
  const t = parseTime(prefsTime) ?? 7 * 60;
  return Math.min(t, LATEST_START_MIN);
}

export interface Decision {
  kind: ReminderKind;
  /** Local day the reminder belongs to. */
  day: string;
}

/**
 * Morning reminder: local time is inside [start, start + LATE_WINDOW_MIN) (and before midnight),
 * nothing was sent for this local day yet and today's reading is not done.
 * Evening nudge: opted in, local time ≥ 20:30, the morning time has passed, still unread, no nudge
 * yet today and no morning reminder in the last NUDGE_GAP_MIN minutes.
 */
export function decide(now: Date, rec: SubscriptionRecord): Decision | null {
  const { day, minutes } = localClock(now, rec.prefs.tz);
  if (rec.state.lastReadDay === day) return null;
  const start = windowStart(rec.prefs.time);

  const morningDue =
    rec.lastNotifiedDay !== day &&
    rec.lastNudgeDay !== day &&
    minutes >= start &&
    minutes < start + LATE_WINDOW_MIN;
  if (morningDue) return { kind: 'morning', day };

  if (rec.prefs.eveningNudge && minutes >= NUDGE_START_MIN && minutes >= start && rec.lastNudgeDay !== day) {
    const last = rec.lastNotifiedAt ? Date.parse(rec.lastNotifiedAt) : NaN;
    const recentMorning =
      rec.lastNotifiedDay === day && Number.isFinite(last) && now.getTime() - last < NUDGE_GAP_MIN * 60_000;
    if (!recentMorning) return { kind: 'nudge', day };
  }
  return null;
}
