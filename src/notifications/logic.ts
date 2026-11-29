/**
 * The pure heart of the daily reminder: when one is due, what it says, and what each delivery
 * layer should do about it. No DOM, no stores — the page, the service worker and the unit tests
 * all import this file, so it must stay free of side effects (relative imports only: the worker
 * build does not need the "@/" alias this way).
 */
import { formatChapter, parseChapterKey, type ChapterKey } from '../lib/canon';
import { dayKey, type DayKey } from '../lib/dates';

/** Every layer shows the daily reminder under this tag, so a repeat replaces instead of stacking. */
export const DAILY_TAG = 'selah-daily';
export const TEST_TAG = 'selah-test';
/** Periodic Background Sync registration tag. */
export const PERIODIC_TAG = 'selah-daily';
/** Local time of the optional evening nudge. */
export const EVENING_TIME = '20:30';
/** The evening nudge only makes sense when the main reminder is comfortably earlier than it. */
export const EVENING_MIN_GAP = 120;
/** Key of the small record the page and the worker share in IndexedDB ('selah' / 'state'). */
export const NOTIFY_KEY = 'selah:notify';
export const SETTINGS_KEY = 'selah:settings';
export const DAILY_KEY = 'selah:daily';
export const PROGRESS_KEY = 'selah:progress';
export const ICON_URL = '/icons/icon-192.png';
export const BADGE_URL = '/icons/badge-96.png';
export const DEFAULT_TIME = '07:30';
/** A due moment this recent counts as "happening now" rather than "missed earlier". */
export const FRESH_MS = 2 * 60_000;

export type ReminderKind = 'daily' | 'evening';
export type PermissionState_ = NotificationPermission | 'unsupported';

/** What the page and the service worker remember between them. */
export interface NotifyRecord {
  /** Local day the daily reminder was last shown (or quietly acknowledged) */
  day?: DayKey;
  /** Local day the evening nudge was last shown */
  evening?: DayKey;
  /** Epoch ms of the last reminder */
  at?: number;
  /** Which layer handled it */
  by?: 'page' | 'sync' | 'push';
  /** VAPID public key the current push subscription was created with */
  pushKey?: string;
  /** Endpoint the server knows this device by */
  pushEndpoint?: string;
  /** Fingerprint of the prefs/state last sent to the server */
  syncHash?: string;
  /** Epoch ms of the last successful server sync */
  syncAt?: number;
  /** Until this moment (epoch ms) pushes are shown as system notifications even when Selah is focused (test pushes) */
  forceUntil?: number;
}

// ───────────────────────────── clock helpers ─────────────────────────────

/** "HH:MM" → minutes since midnight, or null when it is not a valid 24h time. */
export function parseClock(hhmm: unknown): number | null {
  if (typeof hhmm !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** A valid "HH:MM" (zero padded), falling back to the default reminder time. */
export function normalizeClock(hhmm: unknown, fallback: string = DEFAULT_TIME): string {
  const minutes = parseClock(hhmm);
  if (minutes === null) return fallback;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

const minutesOfDay = (d: Date) => d.getHours() * 60 + d.getMinutes();
const reminderMinutes = (time: string) => parseClock(time) ?? (parseClock(DEFAULT_TIME) as number);
const EVENING_MINUTES = parseClock(EVENING_TIME) as number;

/** Whether the evening nudge can do anything useful for this reminder time. */
export function eveningNudgeApplies(time: string): boolean {
  return reminderMinutes(time) <= EVENING_MINUTES - EVENING_MIN_GAP;
}

/** Today's Date for a local "HH:MM". */
function todayAt(now: Date, minutes: number): Date {
  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    Math.floor(minutes / 60),
    minutes % 60,
    0,
    0,
  );
}

// ───────────────────────────── is a reminder due? ─────────────────────────────

export interface DueInput {
  now: Date;
  /** settings.reminder.enabled */
  enabled: boolean;
  /** settings.reminder.time "HH:MM" */
  time: string;
  /** settings.reminder.eveningNudge */
  eveningNudge: boolean;
  /** Today's daily reading has been completed */
  completedToday: boolean;
  record: NotifyRecord;
}

/**
 * Which reminder, if any, is owed right now.
 *  - nothing once today's reading is complete, or while reminders are off;
 *  - 'daily' from the reminder time onwards, once per local day;
 *  - 'evening' from 20:30 onwards when the nudge is on and has not been shown today
 *    (it also stands in for a daily reminder that never got shown).
 */
export function reminderDue(i: DueInput): ReminderKind | null {
  if (!i.enabled || i.completedToday) return null;
  const today = dayKey(i.now);
  const minutes = minutesOfDay(i.now);
  if (
    i.eveningNudge &&
    eveningNudgeApplies(i.time) &&
    minutes >= EVENING_MINUTES &&
    i.record.evening !== today
  ) {
    return 'evening';
  }
  if (minutes >= reminderMinutes(i.time) && i.record.day !== today) return 'daily';
  return null;
}

/** The moment today at which this kind of reminder became due. */
export function dueMoment(kind: ReminderKind, time: string, now: Date): Date {
  return todayAt(now, kind === 'evening' ? EVENING_MINUTES : reminderMinutes(time));
}

/** The record after a reminder has been shown (or acknowledged). */
export function markShown(
  record: NotifyRecord,
  kind: ReminderKind,
  now: Date,
  by: NonNullable<NotifyRecord['by']>,
): NotifyRecord {
  const today = dayKey(now);
  const next: NotifyRecord = { ...record, day: today, at: now.getTime(), by };
  // A reminder shown in the evening covers the nudge too — never two within the same evening.
  if (kind === 'evening' || minutesOfDay(now) >= EVENING_MINUTES - EVENING_MIN_GAP)
    next.evening = today;
  return next;
}

/**
 * When the reminder time is moved to later today (or reminders are switched back on before it),
 * today's reminder has not happened yet at the new time — forget that we already showed one.
 */
export function rearmForNewTime(record: NotifyRecord, time: string, now: Date): NotifyRecord {
  const today = dayKey(now);
  if (record.day !== today || minutesOfDay(now) >= reminderMinutes(time)) return record;
  const { day: _day, evening: _evening, ...rest } = record;
  return rest;
}

/**
 * The next moment the page should wake up and look again: the reminder time, the evening nudge,
 * or just after midnight (to reset the badge) — whichever comes first.
 */
export function nextWake(
  now: Date,
  s: { enabled: boolean; time: string; eveningNudge: boolean },
): Date | null {
  if (!s.enabled) return null;
  const candidates: number[] = [];
  const add = (minutes: number) => {
    const d = todayAt(now, minutes);
    if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
    candidates.push(d.getTime());
  };
  add(reminderMinutes(s.time));
  if (s.eveningNudge && eveningNudgeApplies(s.time)) add(EVENING_MINUTES);
  candidates.push(
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5, 0).getTime(),
  );
  return new Date(Math.min(...candidates));
}

/** The app badge shows while today's reading is still pending after the reminder time. */
export function badgeWanted(
  i: Pick<DueInput, 'now' | 'enabled' | 'time' | 'completedToday'>,
): boolean {
  return i.enabled && !i.completedToday && minutesOfDay(i.now) >= reminderMinutes(i.time);
}

// ───────────────────────────── what should the page do? ─────────────────────────────

export interface LocalInput extends DueInput {
  permission: PermissionState_;
  /** The page is visible and focused */
  foreground: boolean;
  /** Server push delivers reminders to this device */
  pushActive: boolean;
  /** The Today screen is already showing */
  onToday: boolean;
  /** A push for the daily reminder just arrived while Selah was focused */
  fromPush?: boolean;
}

export type LocalAction =
  | { type: 'none' }
  /** Nothing to show, but remember it as handled for today */
  | { type: 'ack'; kind: ReminderKind }
  /** In-app toast */
  | { type: 'toast'; kind: ReminderKind }
  /** System notification */
  | { type: 'notify'; kind: ReminderKind };

/**
 * The local layer's decision.
 *  - In the foreground: a toast if the reminder is happening right now (and you are not already
 *    looking at today's reading); if it was merely missed earlier, opening the app is the reminder.
 *  - In the background: a system notification — unless server push covers this device (it will
 *    deliver; we stand down) or notifications are not allowed.
 */
export function decideLocalAction(i: LocalInput): LocalAction {
  const kind = reminderDue(i);
  if (!kind) return { type: 'none' };
  if (i.foreground) {
    const fresh =
      i.fromPush || i.now.getTime() - dueMoment(kind, i.time, i.now).getTime() <= FRESH_MS;
    if (!fresh || i.onToday) return { type: 'ack', kind };
    return { type: 'toast', kind };
  }
  if (i.pushActive || i.permission !== 'granted') return { type: 'none' };
  return { type: 'notify', kind };
}

// ───────────────────────────── what does it say? ─────────────────────────────

export interface ReminderMessage {
  title: string;
  body: string;
}

export interface MessageInput {
  kind: ReminderKind;
  /** "Psalm 27" — omitted when today's reading has not been drawn yet */
  ref?: string;
  /** Current streak in days */
  streak?: number;
  /** The streak is alive only if something is read today */
  atRisk?: boolean;
}

/** Warm, plain, no exclamation marks. */
export function composeReminder({
  kind,
  ref,
  streak = 0,
  atRisk = streak > 0,
}: MessageInput): ReminderMessage {
  const keep = atRisk && streak >= 2 ? `keep your ${streak}-day streak` : '';
  if (kind === 'evening') {
    const body = ref
      ? keep
        ? `${ref} is still waiting · ${keep}`
        : `${ref} is still waiting for you.`
      : keep
        ? `Your reading is still waiting · ${keep}`
        : 'Your reading is still waiting. A few quiet minutes before the day ends.';
    return { title: 'Before the day ends', body };
  }
  const body = ref
    ? `${ref} · ${keep || 'a few quiet minutes'}`
    : keep
      ? `A few quiet minutes · ${keep}`
      : 'A few quiet minutes with Scripture.';
  return { title: 'Today’s reading is ready', body };
}

/** "Psalm 27" for a chapter key, undefined when the key is not valid. */
export function refLabel(key: ChapterKey | undefined): string | undefined {
  if (!key) return undefined;
  const ref = parseChapterKey(key);
  return ref ? formatChapter(ref.book.id, ref.chapter) : undefined;
}

// ───────────────────────────── server push: wire formats ─────────────────────────────

export interface PushConfig {
  enabled: boolean;
  publicKey: string | null;
}

export const PUSH_UNAVAILABLE: PushConfig = { enabled: false, publicKey: null };

/** base64url (or base64) → bytes. Throws on malformed input. */
export function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padded = value
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(value.length / 4) * 4, '=');
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** bytes → unpadded base64url. */
export function uint8ToUrlBase64(buf: ArrayBuffer | Uint8Array | null | undefined): string {
  if (!buf) return '';
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A VAPID application server key: 65 bytes, uncompressed P-256 point. */
export function isVapidKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{80,100}={0,2}$/.test(value)) return false;
  try {
    const bytes = urlBase64ToUint8Array(value);
    return bytes.length === 65 && bytes[0] === 4;
  } catch {
    return false;
  }
}

/** Validate GET /api/push/config. Anything unexpected (HTML, 404 bodies, bad keys) means "no push". */
export function parsePushConfig(value: unknown): PushConfig {
  if (typeof value !== 'object' || value === null) return PUSH_UNAVAILABLE;
  const v = value as Record<string, unknown>;
  if (v.enabled !== true || !isVapidKey(v.publicKey)) return PUSH_UNAVAILABLE;
  return { enabled: true, publicKey: v.publicKey.replace(/=+$/, '') };
}

/** Do a subscription's key and the server's current key match? */
export function sameServerKey(
  subscriptionKey: ArrayBuffer | null | undefined,
  publicKey: string | null | undefined,
): boolean {
  if (!subscriptionKey || !publicKey) return false;
  return (
    uint8ToUrlBase64(subscriptionKey) ===
    publicKey.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  );
}

export interface PushPrefs {
  time: string;
  /** IANA time zone */
  tz: string;
  eveningNudge: boolean;
  name?: string;
}

export interface PushState {
  /** Latest local day whose daily reading was completed */
  lastReadDay?: DayKey;
  streak?: number;
  /** The local day `todayRef` belongs to */
  todayDay?: DayKey;
  /** "Psalm 27" */
  todayRef?: string;
}

export function buildPushPrefs(
  s: { time: string; eveningNudge: boolean; name?: string },
  tz: string,
): PushPrefs {
  const prefs: PushPrefs = {
    time: normalizeClock(s.time),
    tz: tz || 'UTC',
    eveningNudge: Boolean(s.eveningNudge),
  };
  const name = (s.name ?? '').trim().slice(0, 60);
  if (name) prefs.name = name;
  return prefs;
}

interface DayLike {
  key: ChapterKey;
  completedAt?: string;
}

export function buildPushState(
  days: Record<DayKey, DayLike | undefined>,
  today: DayKey,
  streak: number,
): PushState {
  const state: PushState = {};
  let last: DayKey | undefined;
  for (const day in days) {
    if (days[day]?.completedAt && (!last || day > last)) last = day;
  }
  if (last) state.lastReadDay = last;
  if (streak > 0) state.streak = streak;
  const entry = days[today];
  const ref = refLabel(entry?.key);
  if (entry && ref) {
    state.todayDay = today;
    state.todayRef = ref;
  }
  return state;
}

export interface PushPayload {
  title: string;
  body: string;
  /** Same-origin path to open */
  url: string;
  tag: string;
  badgeCount?: number;
}

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/** A same-origin path, or "/" for anything else (absolute URLs, protocol-relative, junk). */
export function safePath(url: unknown): string {
  if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//') || url.includes('\\'))
    return '/';
  return url;
}

/** Turn whatever arrived in a push into something we can always show. */
export function parsePushPayload(raw: unknown): PushPayload {
  const fallback = composeReminder({ kind: 'daily' });
  const v = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const text = (x: unknown) => (typeof x === 'string' ? x.trim() : '');
  const payload: PushPayload = {
    title: clip(text(v.title) || fallback.title, 80),
    body: clip(text(v.body) || (text(v.title) ? '' : fallback.body), 240),
    url: safePath(v.url),
    tag: text(v.tag).slice(0, 64) || DAILY_TAG,
  };
  if (typeof v.badgeCount === 'number' && Number.isFinite(v.badgeCount) && v.badgeCount >= 0) {
    payload.badgeCount = Math.floor(v.badgeCount);
  }
  return payload;
}

/** Parse a zustand-persisted value ('{"state":…,"version":1}') read straight from IndexedDB. */
export function parsePersisted<T>(value: unknown): T | undefined {
  try {
    const parsed: unknown = typeof value === 'string' ? JSON.parse(value) : value;
    if (typeof parsed !== 'object' || parsed === null) return undefined;
    const state = (parsed as { state?: unknown }).state;
    return typeof state === 'object' && state !== null ? (state as T) : undefined;
  } catch {
    return undefined;
  }
}
