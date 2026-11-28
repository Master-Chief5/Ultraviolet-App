/**
 * Native (Android) reminders, planned ahead: the app schedules the next days' reminders as
 * one-shot local notifications, so they arrive even when Selah is closed — no server involved.
 * Pure: no plugin, no stores. ./native.ts feeds it and applies the result.
 */
import { dayKey, type DayKey } from '../lib/dates';
import {
  EVENING_TIME,
  composeReminder,
  eveningNudgeApplies,
  parseClock,
  DEFAULT_TIME,
  type ReminderKind,
} from './logic';

/** How many days ahead are kept scheduled (today included). */
export const PLAN_DAYS = 14;

export interface PlannedNotification {
  id: number;
  at: Date;
  title: string;
  body: string;
  kind: ReminderKind;
  day: DayKey;
}

export interface PlanInput {
  now: Date;
  reminder: { enabled: boolean; time: string; eveningNudge: boolean };
  /** Reminders only make sense once the welcome flow is done and notifications are allowed */
  active: boolean;
  /** Days whose daily reading is complete */
  completedDays: ReadonlySet<DayKey> | readonly DayKey[];
  /** "Psalm 27" — today's drawn passage, if any */
  todayRef?: string;
  streak?: number;
  atRisk?: boolean;
  /** Ids currently pending with the system (ours only) */
  pending?: readonly number[];
}

export interface Plan {
  schedule: PlannedNotification[];
  /** Pending (or shown) ids that must go: no longer planned, or today's once the reading is done */
  cancel: number[];
}

/** Stable id for a day's reminder: YYYYMMDD·10 + 1 (daily) or + 2 (evening). Fits in a 32-bit int. */
export function reminderId(day: DayKey, kind: ReminderKind): number {
  return Number(day.replace(/-/g, '')) * 10 + (kind === 'daily' ? 1 : 2);
}

/** True for ids made by reminderId (so we never touch the test notification or anything else). */
export function isReminderId(id: number): boolean {
  const k = id % 10;
  return Number.isInteger(id) && id >= 190001011 && (k === 1 || k === 2);
}

function at(base: Date, offsetDays: number, minutes: number): Date {
  return new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() + offsetDays,
    Math.floor(minutes / 60),
    minutes % 60,
    0,
    0,
  );
}

export function planNativeReminders(i: PlanInput): Plan {
  const today = dayKey(i.now);
  const done = new Set(i.completedDays);
  const schedule: PlannedNotification[] = [];
  const r = i.reminder;
  if (i.active && r.enabled) {
    const daily = parseClock(r.time) ?? (parseClock(DEFAULT_TIME) as number);
    const evening =
      r.eveningNudge && eveningNudgeApplies(r.time) ? (parseClock(EVENING_TIME) as number) : null;
    for (let d = 0; d < PLAN_DAYS; d++) {
      const when = at(i.now, d, 0);
      const day = dayKey(when);
      if (done.has(day)) continue;
      const kinds: [ReminderKind, number][] = [['daily', daily]];
      if (evening !== null) kinds.push(['evening', evening]);
      for (const [kind, minutes] of kinds) {
        const moment = at(i.now, d, minutes);
        if (moment.getTime() <= i.now.getTime()) continue;
        const msg =
          day === today
            ? composeReminder({ kind, ref: i.todayRef, streak: i.streak, atRisk: i.atRisk })
            : composeReminder({ kind });
        schedule.push({
          id: reminderId(day, kind),
          at: moment,
          title: msg.title,
          body: msg.body,
          kind,
          day,
        });
      }
    }
  }
  const planned = new Set(schedule.map((s) => s.id));
  const cancel = new Set((i.pending ?? []).filter((id) => isReminderId(id) && !planned.has(id)));
  if (done.has(today) || !i.active || !r.enabled) {
    cancel.add(reminderId(today, 'daily'));
    cancel.add(reminderId(today, 'evening'));
  }
  return { schedule, cancel: [...cancel] };
}
