import { describe, expect, it } from 'vitest';
import { readConfig, isEnabled } from '../_lib/config.js';
import { isAllowedPushHost } from '../_lib/hosts.js';
import { composeReminder, composeTest } from '../_lib/message.js';
import { memoryRateLimiter } from '../_lib/ratelimit.js';
import { classifySendError } from '../_lib/sender.js';
import { idFromPathname, pathnameFor, subscriptionId } from '../_lib/store.js';
import { parseEndpoint, parsePrefs, parseState, parseSubscribeBody } from '../_lib/validate.js';

const prefs = { time: '07:30', tz: 'UTC', eveningNudge: true };

describe('composeReminder', () => {
  it('names today’s passage only when it belongs to the local day', () => {
    const m = composeReminder('morning', prefs, { todayDay: '2026-11-28', todayRef: 'Psalm 27' }, '2026-11-28');
    expect(m).toEqual({ title: 'Today’s reading is ready', body: 'Psalm 27 is waiting.', url: '/', tag: 'selah-daily' });
    const stale = composeReminder('morning', prefs, { todayDay: '2026-11-27', todayRef: 'Psalm 27' }, '2026-11-28');
    expect(stale.body).not.toContain('Psalm 27');
  });

  it('mentions a live streak of two or more days', () => {
    const state = { streak: 9, lastReadDay: '2026-11-27', todayDay: '2026-11-28', todayRef: 'John 3' };
    expect(composeReminder('morning', prefs, state, '2026-11-28').body).toBe('John 3 is waiting. Keep your 9-day streak.');
    expect(composeReminder('morning', prefs, { streak: 1, lastReadDay: '2026-11-27' }, '2026-11-28').body).toBe(
      'Take a few unhurried minutes with Scripture.',
    );
    // broken streak (last read two days ago) is not mentioned
    expect(composeReminder('morning', prefs, { streak: 9, lastReadDay: '2026-11-26' }, '2026-11-28').body).not.toContain('streak');
  });

  it('uses the name in the title and writes the evening nudge', () => {
    expect(composeReminder('morning', { ...prefs, name: 'Ana' }, {}, '2026-11-28').title).toBe('Today’s reading is ready, Ana');
    const n = composeReminder('nudge', prefs, { todayDay: '2026-11-28', todayRef: 'Ruth 1', streak: 3, lastReadDay: '2026-11-27' }, '2026-11-28');
    expect(n).toMatchObject({ title: 'Before the day ends', body: 'Ruth 1 is still waiting. Keep your 3-day streak.' });
  });

  it('never uses exclamation marks and keeps the payload small', () => {
    const long = 'x'.repeat(500);
    for (const kind of ['morning', 'nudge'] as const) {
      const m = composeReminder(kind, { ...prefs, name: long }, { todayDay: '2026-11-28', todayRef: long, streak: 99999, lastReadDay: '2026-11-28' }, '2026-11-28');
      expect(`${m.title}${m.body}`).not.toContain('!');
      expect(JSON.stringify(m).length).toBeLessThan(400);
    }
    expect(composeTest(prefs).body).toContain('7:30 am');
  });
});

describe('validation', () => {
  it('accepts known push services only, over https', () => {
    expect(isAllowedPushHost('fcm.googleapis.com')).toBe(true);
    expect(isAllowedPushHost('wns2-by3p.notify.windows.com')).toBe(true);
    expect(isAllowedPushHost('web.push.apple.com')).toBe(true);
    expect(isAllowedPushHost('updates.push.services.mozilla.com')).toBe(true);
    expect(isAllowedPushHost('evilfcm.googleapis.com.attacker.net')).toBe(false);
    expect(isAllowedPushHost('notfcm.googleapis.co')).toBe(false);
    expect(parseEndpoint('http://fcm.googleapis.com/fcm/send/a').ok).toBe(false);
    expect(parseEndpoint('https://example.com/push').ok).toBe(false);
    expect(parseEndpoint(`https://fcm.googleapis.com/${'a'.repeat(1100)}`).ok).toBe(false);
    expect(parseEndpoint('https://example.com/push', false).ok).toBe(true);
  });

  it('checks prefs and state shapes with clear messages', () => {
    expect(parsePrefs({ time: '7:30', tz: 'UTC', eveningNudge: true })).toEqual({ ok: false, error: 'prefs.time must be "HH:MM" (24-hour)' });
    expect(parsePrefs({ time: '24:00', tz: 'UTC', eveningNudge: true }).ok).toBe(false);
    expect(parsePrefs({ time: '07:30', tz: 'Europe/London; drop', eveningNudge: true }).ok).toBe(false);
    expect(parsePrefs({ time: '07:30', tz: 'UTC', eveningNudge: 'yes' }).ok).toBe(false);
    expect(parsePrefs({ time: '07:30', tz: 'America/Argentina/Buenos_Aires', eveningNudge: false, name: '  Ana\u0007 ' })).toEqual({
      ok: true,
      value: { time: '07:30', tz: 'America/Argentina/Buenos_Aires', eveningNudge: false, name: 'Ana' },
    });
    expect(parseState({ lastReadDay: '2026-02-30' }).ok).toBe(false);
    expect(parseState({ streak: -1 }).ok).toBe(false);
    expect(parseState({ streak: 1.5 }).ok).toBe(false);
    expect(parseState(undefined)).toEqual({ ok: true, value: {} });
    expect(parseState({ lastReadDay: '2026-11-27', streak: 4, todayDay: '2026-11-28', todayRef: 'Psalm 27' }).ok).toBe(true);
  });

  it('validates subscription keys', () => {
    const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/a', keys: { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) } };
    expect(parseSubscribeBody({ subscription, prefs }).ok).toBe(true);
    expect(parseSubscribeBody({ subscription: { ...subscription, keys: { p256dh: 'short', auth: 'A'.repeat(22) } }, prefs }).ok).toBe(false);
    expect(parseSubscribeBody({ subscription: { ...subscription, keys: { p256dh: 'B'.repeat(87), auth: 'bad auth!!!!!!!!!!!' } }, prefs }).ok).toBe(false);
    expect(parseSubscribeBody([]).ok).toBe(false);
  });
});

describe('ids, config, errors, rate limit', () => {
  it('hashes endpoints to stable SHA-256 hex ids and storage paths', () => {
    const id = subscriptionId('https://fcm.googleapis.com/fcm/send/a');
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    expect(subscriptionId('https://fcm.googleapis.com/fcm/send/a')).toBe(id);
    expect(subscriptionId('https://fcm.googleapis.com/fcm/send/b')).not.toBe(id);
    expect(subscriptionId('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(pathnameFor(id)).toBe(`push/subs/${id}.json`);
    expect(idFromPathname(pathnameFor(id))).toBe(id);
    expect(idFromPathname('push/subs/../x.json')).toBeNull();
  });

  it('is enabled only with VAPID keys and storage', () => {
    const vapid = { VAPID_PUBLIC_KEY: 'B'.repeat(87), VAPID_PRIVATE_KEY: 'a'.repeat(43), VAPID_SUBJECT: 'mailto:me@example.com' };
    expect(isEnabled(readConfig({}))).toBe(false);
    expect(isEnabled(readConfig(vapid))).toBe(false);
    expect(isEnabled(readConfig({ ...vapid, BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_x' }))).toBe(true);
    expect(isEnabled(readConfig({ ...vapid, VAPID_SUBJECT: 'me@example.com', BLOB_READ_WRITE_TOKEN: 'x' }))).toBe(false);
    expect(readConfig({ VERCEL_ENV: 'production' }).deployed).toBe(true);
  });

  it('classifies web-push errors', () => {
    expect(classifySendError(Object.assign(new Error('gone'), { statusCode: 410 }))).toEqual({ ok: false, gone: true, status: 410 });
    expect(classifySendError(Object.assign(new Error('nf'), { statusCode: 404 }))).toMatchObject({ gone: true });
    expect(classifySendError(Object.assign(new Error('rate'), { statusCode: 429 }))).toMatchObject({ gone: false, status: 429 });
    expect(classifySendError(new Error('ECONNRESET'))).toMatchObject({ gone: false, status: null });
  });

  it('rate-limits per key in a fixed window', () => {
    let t = 0;
    const rl = memoryRateLimiter(2, 1000, () => t);
    expect([rl.hit('a'), rl.hit('a'), rl.hit('b')]).toEqual([0, 0, 0]);
    expect(rl.hit('a')).toBeGreaterThan(0);
    t = 1000;
    expect(rl.hit('a')).toBe(0);
  });
});
