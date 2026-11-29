import { describe, expect, it } from 'vitest';
import {
  buildPushPrefs,
  buildPushState,
  composeReminder,
  decideLocalAction,
  markShown,
  nextWake,
  normalizeClock,
  parseClock,
  parsePersisted,
  parsePushConfig,
  parsePushPayload,
  rearmForNewTime,
  reminderDue,
  safePath,
  sameServerKey,
  urlBase64ToUint8Array,
  type LocalInput,
} from './logic';

const at = (h: number, m = 0) => new Date(2026, 10, 28, h, m, 0);
const TODAY = '2026-11-28';
// A valid uncompressed P-256 point (0x04 + 64 bytes), base64url.
const KEY = 'B' + 'A'.repeat(86);

describe('clock', () => {
  it('parses and normalises HH:MM', () => {
    expect(parseClock('7:05')).toBe(425);
    expect(parseClock('24:00')).toBeNull();
    expect(parseClock(7)).toBeNull();
    expect(normalizeClock('7:5')).toBe('07:30');
    expect(normalizeClock('7:05')).toBe('07:05');
  });
});

describe('reminderDue', () => {
  const base = {
    enabled: true,
    time: '07:30',
    eveningNudge: false,
    completedToday: false,
    record: {},
  };
  it('is due from the reminder time, once per day', () => {
    expect(reminderDue({ ...base, now: at(7, 29) })).toBeNull();
    expect(reminderDue({ ...base, now: at(7, 30) })).toBe('daily');
    expect(reminderDue({ ...base, now: at(9), record: { day: TODAY } })).toBeNull();
    expect(reminderDue({ ...base, now: at(9), record: { day: '2026-11-27' } })).toBe('daily');
  });
  it('is never due when off or already read', () => {
    expect(reminderDue({ ...base, now: at(9), enabled: false })).toBeNull();
    expect(reminderDue({ ...base, now: at(9), completedToday: true })).toBeNull();
  });
  it('adds the evening nudge only when on and not yet shown', () => {
    const shown = markShown({}, 'daily', at(7, 30), 'page');
    expect(reminderDue({ ...base, now: at(21), record: shown })).toBeNull();
    expect(reminderDue({ ...base, eveningNudge: true, now: at(21), record: shown })).toBe(
      'evening',
    );
    const after = markShown(shown, 'evening', at(21), 'page');
    expect(reminderDue({ ...base, eveningNudge: true, now: at(21, 30), record: after })).toBeNull();
    // A late reminder time makes the nudge pointless.
    expect(
      reminderDue({
        ...base,
        time: '20:00',
        eveningNudge: true,
        now: at(21),
        record: markShown({}, 'daily', at(20), 'page'),
      }),
    ).toBeNull();
  });
  it('re-arms when the time moves later today', () => {
    const rec = markShown({}, 'daily', at(7, 30), 'page');
    expect(rearmForNewTime(rec, '09:00', at(8)).day).toBeUndefined();
    expect(rearmForNewTime(rec, '07:45', at(8)).day).toBe(TODAY);
  });
});

describe('nextWake', () => {
  it('picks the next reminder, nudge or midnight', () => {
    const s = { enabled: true, time: '07:30', eveningNudge: true };
    expect(nextWake(at(6), s)?.getHours()).toBe(7);
    expect(nextWake(at(8), s)?.getHours()).toBe(20);
    const late = nextWake(at(22), s)!;
    expect([late.getDate(), late.getHours()]).toEqual([29, 0]);
    expect(nextWake(at(6), { ...s, enabled: false })).toBeNull();
  });
});

describe('decideLocalAction', () => {
  const base: LocalInput = {
    now: at(7, 30),
    enabled: true,
    time: '07:30',
    eveningNudge: false,
    completedToday: false,
    record: {},
    permission: 'granted',
    foreground: false,
    pushActive: false,
    onToday: false,
  };
  it('notifies in the background, toasts in the foreground', () => {
    expect(decideLocalAction(base)).toEqual({ type: 'notify', kind: 'daily' });
    expect(decideLocalAction({ ...base, foreground: true })).toEqual({
      type: 'toast',
      kind: 'daily',
    });
  });
  it('acknowledges quietly when you are already here or it was missed long ago', () => {
    expect(decideLocalAction({ ...base, foreground: true, onToday: true }).type).toBe('ack');
    expect(decideLocalAction({ ...base, foreground: true, now: at(11) }).type).toBe('ack');
  });
  it('stands down for server push or without permission, and when read', () => {
    expect(decideLocalAction({ ...base, pushActive: true }).type).toBe('none');
    expect(decideLocalAction({ ...base, permission: 'denied' }).type).toBe('none');
    expect(decideLocalAction({ ...base, completedToday: true }).type).toBe('none');
  });
});

describe('messages', () => {
  it('names the passage and the streak, without exclamation marks', () => {
    const m = composeReminder({ kind: 'daily', ref: 'Psalm 27', streak: 9, atRisk: true });
    expect(m.title).toBe('Today’s reading is ready');
    expect(m.body).toBe('Psalm 27 · keep your 9-day streak');
    const e = composeReminder({ kind: 'evening' });
    for (const s of [m.title, m.body, e.title, e.body]) expect(s).not.toContain('!');
  });
});

describe('push wire formats', () => {
  it('treats anything but a valid config as unavailable', () => {
    expect(parsePushConfig('<!doctype html>').enabled).toBe(false);
    expect(parsePushConfig({ enabled: true, publicKey: 'short' }).enabled).toBe(false);
    expect(parsePushConfig({ enabled: false, publicKey: KEY }).enabled).toBe(false);
    expect(parsePushConfig({ enabled: true, publicKey: KEY })).toEqual({
      enabled: true,
      publicKey: KEY,
    });
  });
  it('compares subscription keys', () => {
    expect(sameServerKey(urlBase64ToUint8Array(KEY).buffer, KEY)).toBe(true);
    expect(sameServerKey(null, KEY)).toBe(false);
  });
  it('always produces a showable payload with a same-origin url', () => {
    expect(parsePushPayload(undefined).title).toBe('Today’s reading is ready');
    expect(parsePushPayload({ title: 'Hi', url: 'https://evil.test' }).url).toBe('/');
    expect(safePath('//evil.test')).toBe('/');
    expect(
      parsePushPayload({ title: 'Hi', url: '/read/PSA/27', tag: 'x', badgeCount: 2 }),
    ).toMatchObject({ url: '/read/PSA/27', tag: 'x', badgeCount: 2 });
  });
  it('builds prefs and state', () => {
    expect(
      buildPushPrefs({ time: '7:05', eveningNudge: true, name: ' Ana ' }, 'Europe/Lisbon'),
    ).toEqual({
      time: '07:05',
      tz: 'Europe/Lisbon',
      eveningNudge: true,
      name: 'Ana',
    });
    const days = { '2026-11-27': { key: 'JHN.3', completedAt: 'x' }, [TODAY]: { key: 'PSA.27' } };
    expect(buildPushState(days, TODAY, 4)).toEqual({
      lastReadDay: '2026-11-27',
      streak: 4,
      todayDay: TODAY,
      todayRef: 'Psalm 27',
    });
  });
  it('reads persisted zustand JSON defensively', () => {
    expect(parsePersisted<{ a: number }>('{"state":{"a":1},"version":1}')).toEqual({ a: 1 });
    expect(parsePersisted('nope')).toBeUndefined();
    expect(parsePersisted(undefined)).toBeUndefined();
  });
});
