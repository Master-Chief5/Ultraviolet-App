/** Pure message composition in the app's voice: warm, plain, second person, no exclamation marks. */
import { PUSH_TAG } from './constants.js';
import { addDays } from './schedule.js';
import type { PushPayload, ReminderKind, ReadingState, ReminderPrefs } from './types.js';

const clean = (s: string | undefined, max: number): string =>
  (s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

/** The streak is only worth mentioning while it is still alive (read yesterday or today). */
function liveStreak(state: ReadingState, day: string): number {
  const n = state.streak ?? 0;
  if (n < 2 || !state.lastReadDay) return 0;
  return state.lastReadDay === day || state.lastReadDay === addDays(day, -1) ? n : 0;
}

export function composeReminder(
  kind: ReminderKind,
  prefs: ReminderPrefs,
  state: ReadingState,
  day: string,
): PushPayload {
  const ref = state.todayDay === day ? clean(state.todayRef, 60) : '';
  const streak = liveStreak(state, day);
  const name = clean(prefs.name, 40);
  const keep = streak >= 2 ? `Keep your ${streak}-day streak.` : '';

  let title: string;
  let body: string;
  if (kind === 'nudge') {
    title = 'Before the day ends';
    body = ref ? `${ref} is still waiting.` : 'There is still time for a few quiet verses.';
    body = keep ? `${body} ${keep}` : body;
  } else {
    title = name ? `Today’s reading is ready, ${name}` : 'Today’s reading is ready';
    if (ref) body = keep ? `${ref} is waiting. ${keep}` : `${ref} is waiting.`;
    else body = keep ? `A few quiet minutes with Scripture. ${keep}` : 'Take a few unhurried minutes with Scripture.';
  }
  return { title, body, url: '/', tag: PUSH_TAG };
}

/** "07:30" → "7:30 am" (the subscriber's own clock time, shown in the test message). */
function friendlyTime(time: string): string {
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  if (!m) return time;
  const h = Number(m[1]);
  const suffix = h < 12 ? 'am' : 'pm';
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${suffix}`;
}

export function composeTest(prefs: ReminderPrefs): PushPayload {
  return {
    title: 'Reminders are on',
    body: `Your daily reading will arrive around ${friendlyTime(prefs.time)}, even when Selah is closed.`,
    url: '/',
    tag: 'selah-test',
  };
}
