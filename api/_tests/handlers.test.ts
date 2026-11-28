import { beforeEach, describe, expect, it } from 'vitest';
import { readConfig } from '../_lib/config.js';
import { handleConfig, handleCron, handleSubscribe, handleSync, handleTest, handleUnsubscribe, type Deps } from '../_lib/handlers.js';
import { memoryRateLimiter } from '../_lib/ratelimit.js';
import type { PushSender, SendOutcome } from '../_lib/sender.js';
import { MemoryStore, subscriptionId } from '../_lib/store.js';
import type { PushPayload, PushSubscriptionJSON } from '../_lib/types.js';

const ORIGIN = 'https://selah.example';
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/device-1';
const ENV = {
  VAPID_PUBLIC_KEY: 'B'.repeat(87),
  VAPID_PRIVATE_KEY: 'a'.repeat(43),
  VAPID_SUBJECT: 'mailto:me@example.com',
  BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_test',
  CRON_SECRET: 's3cret',
};

class FakeSender implements PushSender {
  sent: { endpoint: string; payload: PushPayload }[] = [];
  next: SendOutcome[] = [];
  async send(sub: PushSubscriptionJSON, payload: PushPayload): Promise<SendOutcome> {
    const out = this.next.shift() ?? { ok: true };
    if (out.ok) this.sent.push({ endpoint: sub.endpoint, payload });
    return out;
  }
}

let store: MemoryStore;
let sender: FakeSender;
let clock: Date;
let deps: Deps;

function makeDeps(env: Record<string, string> = ENV): Deps {
  return {
    config: readConfig(env),
    store,
    sender,
    now: () => clock,
    limiter: memoryRateLimiter(1000, 60_000),
    testLimiter: memoryRateLimiter(1000, 60_000),
    log: () => undefined,
  };
}

beforeEach(() => {
  store = new MemoryStore();
  sender = new FakeSender();
  clock = new Date('2026-11-28T05:00:00Z');
  deps = makeDeps();
});

function post(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}
const cron = (auth = `Bearer ${ENV.CRON_SECRET}`) =>
  new Request(`${ORIGIN}/api/cron/remind`, { headers: auth ? { authorization: auth } : {} });

const subscription = { endpoint: ENDPOINT, expirationTime: null, keys: { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) } };
// New York, 07:00 reminder. 2026-11-28 is EST (UTC-5): 07:00 local = 12:00Z.
const prefs = { time: '07:00', tz: 'America/New_York', eveningNudge: false };

async function subscribe(state: Record<string, unknown> = {}) {
  const res = await handleSubscribe(post('/api/push/subscribe', { subscription, prefs, state }), deps);
  return { res, body: (await res.json()) as Record<string, unknown> };
}

describe('config', () => {
  it('reports enabled with the public key when configured', async () => {
    const res = await handleConfig(new Request(`${ORIGIN}/api/push/config`), deps);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(await res.json()).toEqual({ enabled: true, publicKey: ENV.VAPID_PUBLIC_KEY });
  });

  it('reports disabled, and every mutating endpoint answers 503, when not configured', async () => {
    deps = makeDeps({});
    expect(await (await handleConfig(new Request(`${ORIGIN}/api/push/config`), deps)).json()).toEqual({ enabled: false, publicKey: null });
    const { res, body } = await subscribe();
    expect(res.status).toBe(503);
    expect(body).toEqual({ ok: false, error: 'push-not-configured' });
    expect((await handleCron(cron(''), deps)).status).toBe(503);
  });

  it('rejects other methods with 405', async () => {
    const res = await handleConfig(new Request(`${ORIGIN}/api/push/config`, { method: 'DELETE' }), deps);
    expect(res.status).toBe(405);
    expect((await handleSubscribe(new Request(`${ORIGIN}/api/push/subscribe`), deps)).status).toBe(405);
  });
});

describe('request hygiene', () => {
  it('requires a same-origin request', async () => {
    const r1 = await handleSubscribe(post('/api/push/subscribe', { subscription, prefs }, { origin: 'https://evil.example' }), deps);
    expect(r1.status).toBe(403);
    const noOrigin = new Request(`${ORIGIN}/api/push/subscribe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    expect((await handleSubscribe(noOrigin, deps)).status).toBe(403);
    const r3 = await handleSubscribe(post('/api/push/subscribe', { subscription, prefs }, { 'sec-fetch-site': 'cross-site' }), deps);
    expect(r3.status).toBe(403);
  });

  it('limits body size, content type and JSON validity', async () => {
    const big = await handleSubscribe(post('/api/push/subscribe', { pad: 'x'.repeat(5000) }), deps);
    expect(big.status).toBe(413);
    expect((await handleSubscribe(post('/api/push/subscribe', '{nope'), deps)).status).toBe(400);
    expect((await handleSubscribe(post('/api/push/subscribe', '{}', { 'content-type': 'text/plain' }), deps)).status).toBe(415);
    const bad = await handleSubscribe(post('/api/push/subscribe', { subscription: { ...subscription, endpoint: 'https://example.com/x' }, prefs }), deps);
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ ok: false, error: 'subscription.endpoint is not a known push service' });
  });

  it('rate-limits per IP', async () => {
    deps = { ...deps, limiter: memoryRateLimiter(1, 60_000) };
    const h = { 'x-forwarded-for': '203.0.113.9' };
    expect((await handleSubscribe(post('/api/push/subscribe', { subscription, prefs }, h), deps)).status).toBe(200);
    const res = await handleSubscribe(post('/api/push/subscribe', { subscription, prefs }, h), deps);
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBeTruthy();
  });

  it('caps the number of stored subscriptions', async () => {
    for (let i = 0; i < 200; i++) store.docs.set(subscriptionId(`https://fcm.googleapis.com/fcm/send/${i}`), '{}');
    const { res, body } = await subscribe();
    expect(res.status).toBe(429);
    expect(body).toEqual({ ok: false, error: 'too-many-subscriptions' });
  });
});

describe('subscribe → sync → cron', () => {
  it('runs the whole daily flow', async () => {
    const { res, body } = await subscribe({ streak: 4, lastReadDay: '2026-11-27' });
    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true, id: subscriptionId(ENDPOINT) });
    const stored = await store.get(subscriptionId(ENDPOINT));
    expect(stored).toMatchObject({ prefs, failures: 0, createdAt: clock.toISOString() });

    // sync today's passage
    const s = await handleSync(
      post('/api/push/sync', { endpoint: ENDPOINT, state: { streak: 4, lastReadDay: '2026-11-27', todayDay: '2026-11-28', todayRef: 'Psalm 27' } }),
      deps,
    );
    expect(s.status).toBe(200);
    expect(await s.json()).toEqual({ ok: true });

    // 06:00 local: too early
    clock = new Date('2026-11-28T11:00:00Z');
    expect(await (await handleCron(cron(), deps)).json()).toEqual({ ok: true, checked: 1, sent: 0, removed: 0, errors: 0 });

    // 07:40 local: sends once
    clock = new Date('2026-11-28T12:40:00Z');
    expect(await (await handleCron(cron(), deps)).json()).toMatchObject({ checked: 1, sent: 1 });
    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0].payload).toEqual({
      title: 'Today’s reading is ready',
      body: 'Psalm 27 is waiting. Keep your 4-day streak.',
      url: '/',
      tag: 'selah-daily',
    });

    // next hour: nothing more
    clock = new Date('2026-11-28T13:30:00Z');
    expect(await (await handleCron(cron(), deps)).json()).toMatchObject({ sent: 0 });

    // the app reports the reading done on the 29th; no reminder that day
    await handleSync(post('/api/push/sync', { endpoint: ENDPOINT, state: { streak: 5, lastReadDay: '2026-11-29' } }), deps);
    clock = new Date('2026-11-29T12:30:00Z');
    expect(await (await handleCron(cron(), deps)).json()).toMatchObject({ sent: 0 });
    expect(sender.sent).toHaveLength(1);

    // the 30th, unread: reminded again (streak still alive from the 29th)
    clock = new Date('2026-11-30T12:10:00Z');
    expect(await (await handleCron(cron(), deps)).json()).toMatchObject({ sent: 1 });
    expect(sender.sent[1].payload.body).toBe('A few quiet minutes with Scripture. Keep your 5-day streak.');
  });

  it('sync of an unknown endpoint is 404 unknown-subscription; prefs update the record', async () => {
    const res = await handleSync(post('/api/push/sync', { endpoint: ENDPOINT, state: {} }), deps);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ ok: false, error: 'unknown-subscription' });
    await subscribe();
    await handleSync(post('/api/push/sync', { endpoint: ENDPOINT, prefs: { ...prefs, time: '06:15' }, state: {} }), deps);
    expect((await store.get(subscriptionId(ENDPOINT)))?.prefs.time).toBe('06:15');
  });

  it('re-subscribing keeps createdAt and the day already notified', async () => {
    await subscribe();
    clock = new Date('2026-11-28T12:40:00Z');
    await handleCron(cron(), deps);
    await subscribe();
    const rec = await store.get(subscriptionId(ENDPOINT));
    expect(rec).toMatchObject({ createdAt: '2026-11-28T05:00:00.000Z', lastNotifiedDay: '2026-11-28' });
    expect(await (await handleCron(cron(), deps)).json()).toMatchObject({ sent: 0 });
  });
});

describe('cron delivery failures', () => {
  beforeEach(async () => {
    await subscribe();
    clock = new Date('2026-11-28T12:40:00Z');
  });

  it('removes a subscription the push service reports gone (410)', async () => {
    sender.next = [{ ok: false, gone: true, status: 410 }];
    expect(await (await handleCron(cron(), deps)).json()).toEqual({ ok: true, checked: 1, sent: 0, removed: 1, errors: 0 });
    expect(await store.list()).toEqual([]);
  });

  it('counts other failures and drops after five in a row, without failing the batch', async () => {
    const other = 'https://updates.push.services.mozilla.com/wpush/v2/other';
    await handleSubscribe(post('/api/push/subscribe', { subscription: { ...subscription, endpoint: other }, prefs }), deps);
    // whichever is sent first fails; the other succeeds
    sender.next = [{ ok: false, gone: false, status: 500, message: 'boom' }];
    const summary = await (await handleCron(cron(), deps)).json();
    expect(summary).toMatchObject({ checked: 2, sent: 1, errors: 1, removed: 0 });

    const failing = (await Promise.all((await store.list()).map((id) => store.get(id)))).find((r) => r!.failures === 1)!;
    await store.put({ ...failing, failures: 4 });
    sender.next = [{ ok: false, gone: false, status: 503, message: 'down' }];
    const second = await (await handleCron(cron(), deps)).json();
    expect(second).toMatchObject({ removed: 1, errors: 1 });
    expect(await store.list()).toHaveLength(1);
  });

  it('removes expired and abandoned subscriptions', async () => {
    const id = subscriptionId(ENDPOINT);
    const rec = (await store.get(id))!;
    await store.put({ ...rec, updatedAt: '2026-06-01T00:00:00.000Z' });
    expect(await (await handleCron(cron(), deps)).json()).toMatchObject({ removed: 1, sent: 0 });
  });
});

describe('cron auth', () => {
  it('requires the bearer secret when CRON_SECRET is set', async () => {
    expect((await handleCron(cron(''), deps)).status).toBe(401);
    expect((await handleCron(cron('Bearer wrong!'), deps)).status).toBe(401);
    expect((await handleCron(cron('s3cret'), deps)).status).toBe(401);
    expect((await handleCron(cron(), deps)).status).toBe(200);
  });

  it('refuses to run on Vercel without CRON_SECRET, but runs locally', async () => {
    const { CRON_SECRET: _omit, ...noSecret } = ENV;
    void _omit;
    deps = makeDeps({ ...noSecret, VERCEL: '1', VERCEL_ENV: 'production' });
    const res = await handleCron(cron(''), deps);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, error: 'cron-secret-not-configured' });
    deps = makeDeps(noSecret);
    expect((await handleCron(cron(''), deps)).status).toBe(200);
  });
});

describe('unsubscribe and test', () => {
  it('unsubscribe is idempotent', async () => {
    await subscribe();
    for (let i = 0; i < 2; i++) {
      const res = await handleUnsubscribe(post('/api/push/unsubscribe', { endpoint: ENDPOINT }), deps);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
    }
    expect(await store.list()).toEqual([]);
  });

  it('sends a real test push to a stored subscription, with a cooldown', async () => {
    expect((await handleTest(post('/api/push/test', { endpoint: ENDPOINT }), deps)).status).toBe(404);
    await subscribe();
    const res = await handleTest(post('/api/push/test', { endpoint: ENDPOINT }), deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(sender.sent[0].payload).toMatchObject({ title: 'Reminders are on', tag: 'selah-test' });
    expect((await handleTest(post('/api/push/test', { endpoint: ENDPOINT }), deps)).status).toBe(429);
    clock = new Date(clock.getTime() + 31_000);
    sender.next = [{ ok: false, gone: true, status: 410 }];
    expect((await handleTest(post('/api/push/test', { endpoint: ENDPOINT }), deps)).status).toBe(404);
    expect(await store.list()).toEqual([]);
  });

  it('reports 502 when the push service fails', async () => {
    await subscribe();
    sender.next = [{ ok: false, gone: false, status: 500, message: 'x' }];
    const res = await handleTest(post('/api/push/test', { endpoint: ENDPOINT }), deps);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ ok: false, error: 'push-failed' });
  });
});
