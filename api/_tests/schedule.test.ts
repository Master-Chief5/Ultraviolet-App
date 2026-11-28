import { describe, expect, it } from 'vitest';
import { decide, localClock, windowStart, addDays } from '../_lib/schedule.js';
import type { SubscriptionRecord } from '../_lib/types.js';

function rec(over: Partial<SubscriptionRecord> & { time?: string; tz?: string; nudge?: boolean } = {}): SubscriptionRecord {
  const { time = '07:00', tz = 'UTC', nudge = false, ...rest } = over;
  return {
    v: 1,
    id: 'x'.repeat(64),
    subscription: { endpoint: 'https://fcm.googleapis.com/x', expirationTime: null, keys: { p256dh: 'p', auth: 'a' } },
    prefs: { time, tz, eveningNudge: nudge },
    state: {},
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    failures: 0,
    ...rest,
  };
}
const at = (iso: string) => new Date(iso);

describe('localClock', () => {
  it('handles half-hour offsets (Asia/Kolkata, UTC+5:30)', () => {
    expect(localClock(at('2026-11-28T01:30:00Z'), 'Asia/Kolkata')).toEqual({ day: '2026-11-28', minutes: 420, tz: 'Asia/Kolkata' });
    expect(localClock(at('2026-11-27T18:29:00Z'), 'Asia/Kolkata')).toMatchObject({ day: '2026-11-27', minutes: 23 * 60 + 59 });
    expect(localClock(at('2026-11-27T18:30:00Z'), 'Asia/Kolkata')).toMatchObject({ day: '2026-11-28', minutes: 0 });
  });

  it('handles UTC+14 (Pacific/Kiritimati): local day is a day ahead of UTC', () => {
    expect(localClock(at('2026-11-27T17:30:00Z'), 'Pacific/Kiritimati')).toMatchObject({ day: '2026-11-28', minutes: 450 });
  });

  it('follows Pacific/Auckland DST in both directions', () => {
    // 5 Apr 2026: NZDT (+13) ends at 03:00 → 02:00 NZST (+12)
    expect(localClock(at('2026-04-04T13:00:00Z'), 'Pacific/Auckland')).toMatchObject({ day: '2026-04-05', minutes: 120 });
    expect(localClock(at('2026-04-04T19:00:00Z'), 'Pacific/Auckland')).toMatchObject({ day: '2026-04-05', minutes: 420 });
    // 27 Sep 2026: NZST (+12) → NZDT (+13) at 02:00
    expect(localClock(at('2026-09-26T18:00:00Z'), 'Pacific/Auckland')).toMatchObject({ day: '2026-09-27', minutes: 420 });
  });

  it('falls back to UTC for an unknown zone', () => {
    expect(localClock(at('2026-11-28T09:15:00Z'), 'Mars/Olympus_Mons')).toEqual({ day: '2026-11-28', minutes: 555, tz: 'UTC' });
  });

  it('addDays crosses month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('decide — morning reminder', () => {
  it('is due from the chosen time until three hours later, in the subscriber zone', () => {
    const r = rec({ tz: 'Asia/Kolkata', time: '07:00' });
    expect(decide(at('2026-11-28T01:29:00Z'), r)).toBeNull();
    expect(decide(at('2026-11-28T01:30:00Z'), r)).toEqual({ kind: 'morning', day: '2026-11-28' });
    expect(decide(at('2026-11-28T04:29:00Z'), r)).toEqual({ kind: 'morning', day: '2026-11-28' });
    expect(decide(at('2026-11-28T04:30:00Z'), r)).toBeNull();
  });

  it('is not repeated once sent for the local day, and returns the next local day', () => {
    const r = rec({ tz: 'Pacific/Kiritimati', lastNotifiedDay: '2026-11-28' });
    expect(decide(at('2026-11-27T17:30:00Z'), r)).toBeNull();
    expect(decide(at('2026-11-28T17:30:00Z'), r)).toEqual({ kind: 'morning', day: '2026-11-29' });
  });

  it('is skipped when today has been read (local day, not the UTC day)', () => {
    const now = at('2026-11-27T17:30:00Z'); // 07:30 on 28 Nov in Kiritimati
    expect(decide(now, rec({ tz: 'Pacific/Kiritimati', state: { lastReadDay: '2026-11-28' } }))).toBeNull();
    expect(decide(now, rec({ tz: 'Pacific/Kiritimati', state: { lastReadDay: '2026-11-27' } }))).toEqual({
      kind: 'morning',
      day: '2026-11-28',
    });
  });

  it('survives the New York spring-forward gap (02:30 does not exist on 8 Mar 2026)', () => {
    const r = rec({ tz: 'America/New_York', time: '02:30' });
    expect(decide(at('2026-03-08T06:59:00Z'), r)).toBeNull(); // 01:59 EST
    expect(decide(at('2026-03-08T07:00:00Z'), r)).toEqual({ kind: 'morning', day: '2026-03-08' }); // 03:00 EDT
  });

  it('sends once across the New York fall-back repeat (01:30 happens twice on 1 Nov 2026)', () => {
    const r = rec({ tz: 'America/New_York', time: '01:30' });
    const first = decide(at('2026-11-01T05:30:00Z'), r); // 01:30 EDT
    expect(first).toEqual({ kind: 'morning', day: '2026-11-01' });
    expect(decide(at('2026-11-01T06:30:00Z'), { ...r, lastNotifiedDay: '2026-11-01' })).toBeNull(); // 01:30 EST
  });

  it('opens late-night windows no later than 22:00 so a run always lands before midnight', () => {
    expect(windowStart('23:30')).toBe(22 * 60);
    expect(windowStart('06:15')).toBe(6 * 60 + 15);
    const r = rec({ time: '23:30' });
    expect(decide(at('2026-11-28T21:59:00Z'), r)).toBeNull();
    expect(decide(at('2026-11-28T22:10:00Z'), r)).toEqual({ kind: 'morning', day: '2026-11-28' });
    expect(decide(at('2026-11-29T00:10:00Z'), r)).toBeNull(); // the next day, before its window
  });
});

describe('decide — evening nudge', () => {
  const sentMorning = { lastNotifiedDay: '2026-11-28', lastNotifiedAt: '2026-11-28T07:10:00.000Z' };

  it('nudges after 20:30 when still unread', () => {
    const r = rec({ nudge: true, ...sentMorning });
    expect(decide(at('2026-11-28T20:29:00Z'), r)).toBeNull();
    expect(decide(at('2026-11-28T20:40:00Z'), r)).toEqual({ kind: 'nudge', day: '2026-11-28' });
  });

  it('stays quiet when read, opted out, or already nudged', () => {
    const now = at('2026-11-28T21:00:00Z');
    expect(decide(now, rec({ nudge: true, ...sentMorning, state: { lastReadDay: '2026-11-28' } }))).toBeNull();
    expect(decide(now, rec({ nudge: false, ...sentMorning }))).toBeNull();
    expect(decide(now, rec({ nudge: true, ...sentMorning, lastNudgeDay: '2026-11-28' }))).toBeNull();
  });

  it('never nudges before the chosen time, nor right after a late morning reminder', () => {
    const r = rec({ nudge: true, time: '21:00' });
    expect(decide(at('2026-11-28T20:40:00Z'), r)).toBeNull();
    expect(decide(at('2026-11-28T21:05:00Z'), r)).toEqual({ kind: 'morning', day: '2026-11-28' });
    const after = { ...r, lastNotifiedDay: '2026-11-28', lastNotifiedAt: '2026-11-28T21:05:00.000Z' };
    expect(decide(at('2026-11-28T23:30:00Z'), after)).toBeNull();
  });

  it('a nudge also covers a missed morning reminder for that day', () => {
    const r = rec({ nudge: true, time: '07:00', lastNudgeDay: '2026-11-28' });
    expect(decide(at('2026-11-28T21:00:00Z'), r)).toBeNull();
  });
});

describe('decide — simulated Hobby cron cadence (one run per UTC hour, anywhere in the hour)', () => {
  const zones = ['UTC', 'Asia/Kolkata', 'Pacific/Kiritimati', 'Pacific/Auckland', 'America/New_York', 'Pacific/Chatham'];
  const times = ['00:00', '05:45', '07:00', '12:30', '19:59', '21:00', '21:59', '23:30'];
  // Ranges that include DST changes (NY 8 Mar, Auckland 5 Apr / 27 Sep, NY 1 Nov).
  const ranges = ['2026-03-06', '2026-04-03', '2026-09-25', '2026-10-30'];
  const patterns: Record<string, (h: number) => number> = {
    early: () => 0,
    late: () => 59,
    zigzag: (h) => (h % 2 ? 0 : 59), // worst case: runs 119 min apart
    zagzig: (h) => (h % 2 ? 59 : 0),
    pseudo: (h) => (h * 37 + 11) % 60,
  };

  it('delivers exactly one reminder per local day, never early (except clamped) and at most 3 h late', () => {
    for (const tz of zones)
      for (const time of times)
        for (const start of ranges)
          for (const [name, minuteOf] of Object.entries(patterns)) {
            let r = rec({ tz, time });
            const sent = new Map<string, number>();
            const base = Date.parse(`${start}T00:00:00Z`);
            for (let h = 0; h < 24 * 6; h++) {
              const now = new Date(base + h * 3_600_000 + minuteOf(h) * 60_000);
              const d = decide(now, r);
              if (d?.kind === 'morning') {
                sent.set(d.day, (sent.get(d.day) ?? 0) + 1);
                const { minutes } = localClock(now, tz);
                const startMin = windowStart(time);
                expect(minutes, `${tz} ${time} ${name}`).toBeGreaterThanOrEqual(startMin);
                expect(minutes - startMin, `${tz} ${time} ${name}`).toBeLessThan(180);
                r = { ...r, lastNotifiedDay: d.day, lastNotifiedAt: now.toISOString() };
              }
            }
            // Interior local days (fully covered by the simulated span) must have exactly one.
            for (let i = 2; i <= 4; i++) {
              const day = addDays(start, i);
              expect(sent.get(day), `${tz} ${time} ${name} ${day}`).toBe(1);
            }
            for (const n of sent.values()) expect(n).toBe(1);
          }
  });
});
