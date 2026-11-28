/** Wire and storage shapes for the push-reminder service. */

export interface PushSubscriptionJSON {
  endpoint: string;
  expirationTime: number | null;
  keys: { p256dh: string; auth: string };
}

export interface ReminderPrefs {
  /** "HH:MM", 24-hour, local to `tz`. */
  time: string;
  /** IANA zone as reported by the browser. */
  tz: string;
  eveningNudge: boolean;
  name?: string;
}

export interface ReadingState {
  lastReadDay?: string;
  streak?: number;
  todayDay?: string;
  todayRef?: string;
}

export interface SubscriptionRecord {
  v: 1;
  /** SHA-256 hex of the endpoint. */
  id: string;
  subscription: PushSubscriptionJSON;
  prefs: ReminderPrefs;
  state: ReadingState;
  createdAt: string;
  updatedAt: string;
  /** Local day (in prefs.tz) of the last morning reminder. */
  lastNotifiedDay?: string;
  /** ISO instant of the last morning reminder. */
  lastNotifiedAt?: string;
  /** Local day of the last evening nudge. */
  lastNudgeDay?: string;
  /** ISO instant of the last test push. */
  lastTestAt?: string;
  /** Consecutive failed deliveries. */
  failures: number;
}

export type ReminderKind = 'morning' | 'nudge';

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
}
