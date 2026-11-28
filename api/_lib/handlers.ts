/**
 * The HTTP handlers, written against injected dependencies so tests can run them with Request
 * objects, an in-memory store and a fake push sender. The routed files in api/push and api/cron
 * are one-line wrappers around these.
 */
import { timingSafeEqual } from 'node:crypto';
import {
  CRON_BUDGET_MS,
  CRON_CONCURRENCY,
  MAX_FAILURES,
  MAX_SUBSCRIPTIONS,
  STALE_AFTER_DAYS,
  TEST_COOLDOWN_SECONDS,
} from './constants.js';
import { isEnabled, type ServiceConfig } from './config.js';
import { HttpError, clientIp, fail, json, methodNotAllowed, readJson, sameOrigin } from './http.js';
import { composeReminder, composeTest } from './message.js';
import type { RateLimiter } from './ratelimit.js';
import { decide } from './schedule.js';
import type { PushSender } from './sender.js';
import { subscriptionId, type SubscriptionStore } from './store.js';
import type { SubscriptionRecord } from './types.js';
import { parseEndpointBody, parseSubscribeBody, parseSyncBody } from './validate.js';

export interface Deps {
  config: ServiceConfig;
  store: SubscriptionStore;
  sender: PushSender;
  now: () => Date;
  /** Per-IP limiter for subscribe/sync/unsubscribe. */
  limiter: RateLimiter;
  /** Stricter per-IP limiter for test pushes. */
  testLimiter: RateLimiter;
  log: (event: string, data?: Record<string, unknown>) => void;
}

type Handler = (request: Request, deps: Deps) => Promise<Response>;

/** Short, non-identifying id prefix for logs (never log endpoints or keys). */
const short = (id: string) => id.slice(0, 8);

/** Wraps a handler with the error boundary every endpoint shares. */
function guarded(name: string, fn: Handler): Handler {
  return async (request, deps) => {
    try {
      return await fn(request, deps);
    } catch (err) {
      if (err instanceof HttpError) return fail(err.status, err.code);
      deps.log(`${name}:error`, { message: err instanceof Error ? err.message.slice(0, 200) : 'unknown' });
      return fail(500, 'internal-error');
    }
  };
}

/** Shared preamble for the browser-facing POST endpoints. Returns a Response to short-circuit. */
function preflight(request: Request, deps: Deps, limiter: RateLimiter): Response | null {
  if (request.method !== 'POST') return methodNotAllowed('POST');
  if (!sameOrigin(request)) return fail(403, 'cross-origin-forbidden');
  if (!isEnabled(deps.config)) return fail(503, 'push-not-configured');
  const wait = limiter.hit(clientIp(request));
  if (wait > 0) return fail(429, 'rate-limited', { 'retry-after': String(wait) });
  return null;
}

// ─────────────────────────────── GET /api/push/config ───────────────────────────────

export const handleConfig: Handler = guarded('config', async (request, deps) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') return methodNotAllowed('GET, HEAD');
  const enabled = isEnabled(deps.config);
  return json({ enabled, publicKey: enabled ? deps.config.vapid!.publicKey : null });
});

// ─────────────────────────────── POST /api/push/subscribe ───────────────────────────────

export const handleSubscribe: Handler = guarded('subscribe', async (request, deps) => {
  const early = preflight(request, deps, deps.limiter);
  if (early) return early;
  const parsed = parseSubscribeBody(await readJson(request));
  if (!parsed.ok) return fail(400, parsed.error);
  const { subscription, prefs, state } = parsed.value;

  const id = subscriptionId(subscription.endpoint);
  const nowIso = deps.now().toISOString();
  const existing = await deps.store.get(id);
  if (!existing) {
    const count = (await deps.store.list()).length;
    if (count >= MAX_SUBSCRIPTIONS) return fail(429, 'too-many-subscriptions');
  }
  const record: SubscriptionRecord = {
    ...existing,
    v: 1,
    id,
    subscription,
    prefs,
    state,
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
    failures: 0,
  };
  await deps.store.put(record);
  deps.log('subscribe', { id: short(id), renewed: Boolean(existing) });
  return json({ ok: true, id });
});

// ─────────────────────────────── POST /api/push/sync ───────────────────────────────

export const handleSync: Handler = guarded('sync', async (request, deps) => {
  const early = preflight(request, deps, deps.limiter);
  if (early) return early;
  const parsed = parseSyncBody(await readJson(request));
  if (!parsed.ok) return fail(400, parsed.error);
  const { endpoint, prefs, state } = parsed.value;

  const id = subscriptionId(endpoint);
  const existing = await deps.store.get(id);
  if (!existing) return fail(404, 'unknown-subscription');
  await deps.store.put({
    ...existing,
    prefs: prefs ?? existing.prefs,
    state,
    updatedAt: deps.now().toISOString(),
  });
  return json({ ok: true });
});

// ─────────────────────────────── POST /api/push/unsubscribe ───────────────────────────────

export const handleUnsubscribe: Handler = guarded('unsubscribe', async (request, deps) => {
  const early = preflight(request, deps, deps.limiter);
  if (early) return early;
  const parsed = parseEndpointBody(await readJson(request), false);
  if (!parsed.ok) return fail(400, parsed.error);
  const id = subscriptionId(parsed.value);
  if (await deps.store.get(id)) {
    await deps.store.delete(id);
    deps.log('unsubscribe', { id: short(id) });
  }
  return json({ ok: true });
});

// ─────────────────────────────── POST /api/push/test ───────────────────────────────

export const handleTest: Handler = guarded('test', async (request, deps) => {
  const early = preflight(request, deps, deps.testLimiter);
  if (early) return early;
  const parsed = parseEndpointBody(await readJson(request));
  if (!parsed.ok) return fail(400, parsed.error);
  const id = subscriptionId(parsed.value);
  const record = await deps.store.get(id);
  if (!record) return fail(404, 'unknown-subscription');

  const now = deps.now();
  const last = record.lastTestAt ? Date.parse(record.lastTestAt) : NaN;
  if (Number.isFinite(last) && now.getTime() - last < TEST_COOLDOWN_SECONDS * 1000) {
    const wait = Math.ceil((last + TEST_COOLDOWN_SECONDS * 1000 - now.getTime()) / 1000);
    return fail(429, 'rate-limited', { 'retry-after': String(Math.max(1, wait)) });
  }

  const outcome = await deps.sender.send(record.subscription, composeTest(record.prefs));
  if (outcome.ok) {
    await deps.store.put({ ...record, lastTestAt: now.toISOString(), failures: 0 });
    return json({ ok: true });
  }
  if (outcome.gone) {
    await deps.store.delete(id);
    deps.log('test:gone', { id: short(id), status: outcome.status });
    return fail(404, 'unknown-subscription');
  }
  deps.log('test:failed', { id: short(id), status: outcome.status, message: outcome.message });
  return fail(502, 'push-failed');
});

// ─────────────────────────────── GET /api/cron/remind ───────────────────────────────

function bearerMatches(header: string | null, secret: string): boolean {
  if (!header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface CronSummary {
  ok: boolean;
  checked: number;
  sent: number;
  removed: number;
  errors: number;
  /** Subscriptions left for the next run because the time budget ran out. */
  deferred?: number;
}

/** Runs `worker` over `items` with at most `limit` in flight; stops starting new ones once `stop()` is true. */
async function pool<T>(items: T[], limit: number, stop: () => boolean, worker: (item: T) => Promise<void>): Promise<number> {
  let next = 0;
  let skipped = 0;
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      if (stop()) {
        skipped = items.length - next;
        next = items.length;
        return;
      }
      const item = items[next++];
      await worker(item);
    }
  });
  await Promise.all(lanes);
  return skipped;
}

export const handleCron: Handler = guarded('cron', async (request, deps) => {
  if (request.method !== 'GET' && request.method !== 'POST') return methodNotAllowed('GET, POST');
  const secret = deps.config.cronSecret;
  if (secret) {
    if (!bearerMatches(request.headers.get('authorization'), secret)) return fail(401, 'unauthorized');
  } else if (deps.config.deployed) {
    return fail(503, 'cron-secret-not-configured');
  }
  if (!isEnabled(deps.config)) return fail(503, 'push-not-configured');

  const started = Date.now();
  const now = deps.now();
  const summary: CronSummary = { ok: true, checked: 0, sent: 0, removed: 0, errors: 0 };
  const ids = await deps.store.list();
  const staleBefore = now.getTime() - STALE_AFTER_DAYS * 86_400_000;

  const remove = async (id: string, reason: string) => {
    await deps.store.delete(id);
    summary.removed++;
    deps.log('cron:removed', { id: short(id), reason });
  };

  const deferred = await pool(ids, CRON_CONCURRENCY, () => Date.now() - started > CRON_BUDGET_MS, async (id) => {
    try {
      const rec = await deps.store.get(id);
      if (!rec) return;
      summary.checked++;
      const exp = rec.subscription.expirationTime;
      if (typeof exp === 'number' && exp > 0 && exp < now.getTime()) return remove(id, 'expired');
      if (Date.parse(rec.updatedAt) < staleBefore) return remove(id, 'stale');

      const due = decide(now, rec);
      if (!due) return;
      const outcome = await deps.sender.send(rec.subscription, composeReminder(due.kind, rec.prefs, rec.state, due.day));
      if (outcome.ok) {
        summary.sent++;
        const mark =
          due.kind === 'morning'
            ? { lastNotifiedDay: due.day, lastNotifiedAt: now.toISOString() }
            : { lastNudgeDay: due.day };
        await deps.store.put({ ...rec, ...mark, failures: 0 });
      } else if (outcome.gone) {
        await remove(id, `gone-${outcome.status}`);
      } else {
        summary.errors++;
        const failures = (rec.failures ?? 0) + 1;
        deps.log('cron:send-failed', { id: short(id), status: outcome.status, failures });
        if (failures >= MAX_FAILURES) await remove(id, 'failing');
        else await deps.store.put({ ...rec, failures });
      }
    } catch (err) {
      summary.errors++;
      deps.log('cron:error', { id: short(id), message: err instanceof Error ? err.message.slice(0, 200) : 'unknown' });
    }
  });
  if (deferred > 0) summary.deferred = deferred;
  deps.log('cron:done', { ...summary });
  return json(summary);
});
