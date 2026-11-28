/** Strict, dependency-free validation of request bodies. Every function returns a value or an error string. */
import { isAllowedPushHost } from './hosts.js';
import { parseTime } from './schedule.js';
import type { PushSubscriptionJSON, ReadingState, ReminderPrefs } from './types.js';

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(error: string): Result<T> => ({ ok: false, error });

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const B64URL = /^[A-Za-z0-9_-]+={0,2}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TZ = /^[A-Za-z0-9_+\-/]{1,64}$/;
const CONTROL = /[\u0000-\u001f\u007f]/g;

export function validDay(s: string): boolean {
  if (!DAY.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}

export function parseEndpoint(v: unknown, requireKnownHost = true): Result<string> {
  if (typeof v !== 'string' || v.length === 0) return fail('endpoint must be a string');
  if (v.length > 1024) return fail('endpoint is too long');
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    return fail('endpoint must be a URL');
  }
  if (url.protocol !== 'https:') return fail('endpoint must use https');
  if (url.username || url.password) return fail('endpoint must not contain credentials');
  if (requireKnownHost && !isAllowedPushHost(url.hostname)) return fail('endpoint is not a known push service');
  return ok(v);
}

export function parseSubscription(v: unknown): Result<PushSubscriptionJSON> {
  if (!isObj(v)) return fail('subscription must be an object');
  const endpoint = parseEndpoint(v.endpoint);
  if (!endpoint.ok) return fail(`subscription.${endpoint.error}`);
  const exp = v.expirationTime;
  if (exp !== undefined && exp !== null && (typeof exp !== 'number' || !Number.isFinite(exp) || exp < 0)) {
    return fail('subscription.expirationTime must be a number or null');
  }
  const keys = v.keys;
  if (!isObj(keys)) return fail('subscription.keys must be an object');
  const { p256dh, auth } = keys;
  if (typeof p256dh !== 'string' || p256dh.length < 40 || p256dh.length > 200 || !B64URL.test(p256dh)) {
    return fail('subscription.keys.p256dh is invalid');
  }
  if (typeof auth !== 'string' || auth.length < 16 || auth.length > 64 || !B64URL.test(auth)) {
    return fail('subscription.keys.auth is invalid');
  }
  return ok({ endpoint: endpoint.value, expirationTime: typeof exp === 'number' ? exp : null, keys: { p256dh, auth } });
}

export function parsePrefs(v: unknown): Result<ReminderPrefs> {
  if (!isObj(v)) return fail('prefs must be an object');
  if (typeof v.time !== 'string' || parseTime(v.time) === null) return fail('prefs.time must be "HH:MM" (24-hour)');
  if (typeof v.tz !== 'string' || !TZ.test(v.tz)) return fail('prefs.tz must be an IANA time zone');
  if (typeof v.eveningNudge !== 'boolean') return fail('prefs.eveningNudge must be a boolean');
  const prefs: ReminderPrefs = { time: v.time, tz: v.tz, eveningNudge: v.eveningNudge };
  if (v.name !== undefined && v.name !== null) {
    if (typeof v.name !== 'string' || v.name.length > 80) return fail('prefs.name must be a short string');
    const name = v.name.replace(CONTROL, '').trim().slice(0, 40);
    if (name) prefs.name = name;
  }
  return ok(prefs);
}

export function parseState(v: unknown): Result<ReadingState> {
  if (v === undefined || v === null) return ok({});
  if (!isObj(v)) return fail('state must be an object');
  const state: ReadingState = {};
  for (const k of ['lastReadDay', 'todayDay'] as const) {
    const d = v[k];
    if (d === undefined || d === null) continue;
    if (typeof d !== 'string' || !validDay(d)) return fail(`state.${k} must be "YYYY-MM-DD"`);
    state[k] = d;
  }
  if (v.streak !== undefined && v.streak !== null) {
    if (typeof v.streak !== 'number' || !Number.isInteger(v.streak) || v.streak < 0 || v.streak > 100_000) {
      return fail('state.streak must be a non-negative integer');
    }
    state.streak = v.streak;
  }
  if (v.todayRef !== undefined && v.todayRef !== null) {
    if (typeof v.todayRef !== 'string' || v.todayRef.length > 80) return fail('state.todayRef must be a short string');
    const ref = v.todayRef.replace(CONTROL, '').trim().slice(0, 60);
    if (ref) state.todayRef = ref;
  }
  return ok(state);
}

export interface SubscribeBody {
  subscription: PushSubscriptionJSON;
  prefs: ReminderPrefs;
  state: ReadingState;
}

export function parseSubscribeBody(v: unknown): Result<SubscribeBody> {
  if (!isObj(v)) return fail('body must be a JSON object');
  const subscription = parseSubscription(v.subscription);
  if (!subscription.ok) return subscription;
  const prefs = parsePrefs(v.prefs);
  if (!prefs.ok) return prefs;
  const state = parseState(v.state);
  if (!state.ok) return state;
  return ok({ subscription: subscription.value, prefs: prefs.value, state: state.value });
}

export interface SyncBody {
  endpoint: string;
  prefs?: ReminderPrefs;
  state: ReadingState;
}

export function parseSyncBody(v: unknown): Result<SyncBody> {
  if (!isObj(v)) return fail('body must be a JSON object');
  const endpoint = parseEndpoint(v.endpoint);
  if (!endpoint.ok) return endpoint;
  let prefs: ReminderPrefs | undefined;
  if (v.prefs !== undefined && v.prefs !== null) {
    const p = parsePrefs(v.prefs);
    if (!p.ok) return p;
    prefs = p.value;
  }
  const state = parseState(v.state);
  if (!state.ok) return state;
  return ok({ endpoint: endpoint.value, prefs, state: state.value });
}

/** { endpoint } bodies (unsubscribe, test). Unknown hosts are allowed for unsubscribe so cleanup never fails. */
export function parseEndpointBody(v: unknown, requireKnownHost = true): Result<string> {
  if (!isObj(v)) return fail('body must be a JSON object');
  return parseEndpoint(v.endpoint, requireKnownHost);
}
