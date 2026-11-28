/** Local-calendar date helpers. A DayKey is the user's local date as "YYYY-MM-DD". */
export type DayKey = string;

const pad = (n: number) => String(n).padStart(2, '0');

/** Local date → "YYYY-MM-DD". */
export function dayKey(d: Date = new Date()): DayKey {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "YYYY-MM-DD" → Date at local noon (noon avoids DST edge cases when adding days). */
export function parseDayKey(key: DayKey): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1, 12, 0, 0, 0);
}

export function isDayKey(s: unknown): s is DayKey {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parseDayKey(s).getTime());
}

export function addDays(key: DayKey, n: number): DayKey {
  const d = parseDayKey(key);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}

/** Whole days from a to b (b - a). */
export function diffDays(a: DayKey, b: DayKey): number {
  return Math.round((parseDayKey(b).getTime() - parseDayKey(a).getTime()) / 86_400_000);
}

export function todayKey(): DayKey {
  return dayKey(new Date());
}

/** Milliseconds until the next local midnight (at least 1s). */
export function msUntilMidnight(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1, 0);
  return Math.max(1000, next.getTime() - now.getTime());
}

export type DayPart = 'morning' | 'afternoon' | 'evening' | 'night';

export function dayPart(d: Date = new Date()): DayPart {
  const h = d.getHours();
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 17) return 'afternoon';
  if (h >= 17 && h < 21) return 'evening';
  return 'night';
}

/** "Good morning" / "Good afternoon" / "Good evening" / "Peace tonight". */
export function greeting(d: Date = new Date()): string {
  switch (dayPart(d)) {
    case 'morning':
      return 'Good morning';
    case 'afternoon':
      return 'Good afternoon';
    case 'evening':
      return 'Good evening';
    default:
      return 'Peace tonight';
  }
}

/** "Saturday, November 28" */
export function formatLongDate(d: Date | DayKey): string {
  const date = typeof d === 'string' ? parseDayKey(d) : d;
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
}

/** "Nov 28" (adds the year when it is not the current one). */
export function formatShortDate(d: Date | DayKey): string {
  const date = typeof d === 'string' ? parseDayKey(d) : d;
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/** "Today", "Yesterday", "3 days ago", or a short date for older days. */
export function formatRelativeDay(key: DayKey, today: DayKey = todayKey()): string {
  const n = diffDays(key, today);
  if (n === 0) return 'Today';
  if (n === 1) return 'Yesterday';
  if (n > 1 && n < 7) return `${n} days ago`;
  if (n === -1) return 'Tomorrow';
  return formatShortDate(key);
}

/** "7:30 AM" from "07:30" using the user's locale. */
export function formatClock(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date();
  d.setHours(h || 0, m || 0, 0, 0);
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** "h:mm a" style time of an ISO timestamp. */
export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** The next Date at which a daily "HH:MM" local time occurs (strictly in the future). */
export function nextOccurrence(hhmm: string, now: Date = new Date()): Date {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h || 0, m || 0, 0, 0);
  if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
  return d;
}

export function timeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}
