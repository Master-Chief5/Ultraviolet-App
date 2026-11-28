/// <reference lib="webworker" />
/**
 * Selah's service worker (built by vite-plugin-pwa, strategies: 'injectManifest').
 *
 *  - Precaches the app shell (and the default translation) so Selah opens offline.
 *  - Serves every other /data/** file cache-first once it has been fetched: translations, the
 *    topical index, cross references and the meaning-search pack all work offline after first use.
 *  - Shows the daily reminder: from Web Push when the reminder service is deployed, and from
 *    Periodic Background Sync where the browser offers it.
 *
 * The worker cannot use the zustand stores; it reads their persisted JSON straight from IndexedDB
 * (see ./notifications/db) and shares one small 'selah:notify' record with the page so that the
 * three delivery layers never remind twice for the same day.
 *
 * Messages:  page → worker  { type: 'SKIP_WAITING' }
 *            worker → page  { type: 'NAVIGATE', url }   open this route (notification tapped)
 *                           { type: 'PUSH', payload }   a reminder arrived while Selah was focused
 */
import { clientsClaim } from 'workbox-core';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';
import { dayKey } from './lib/dates';
import { streaks } from './lib/stats';
import { readNotify, readPersisted, writeNotify } from './notifications/db';
import {
  BADGE_URL,
  DAILY_KEY,
  DAILY_TAG,
  ICON_URL,
  PERIODIC_TAG,
  PROGRESS_KEY,
  SETTINGS_KEY,
  buildPushPrefs,
  buildPushState,
  composeReminder,
  markShown,
  parsePushConfig,
  parsePushPayload,
  refLabel,
  reminderDue,
  safePath,
  urlBase64ToUint8Array,
  type PushPayload,
} from './notifications/logic';
import type { DailyData } from './store/daily';
import type { ProgressData } from './store/progress';
import type { SettingsData } from './store/settings';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null } | string>;
};

/** Notification options the platform supports but TypeScript's DOM lib does not list. */
type RichNotificationOptions = NotificationOptions & { renotify?: boolean; timestamp?: number };

// ───────────────────────────── caching ─────────────────────────────

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

/** Bump the suffix to drop every runtime-cached data file on the next activation. */
const DATA_CACHE = 'selah-data-v1';
const DAY = 24 * 60 * 60;

const isHtml = (response: Response) => (response.headers.get('content-type') ?? '').includes('text/html');

registerRoute(
  ({ url, request }) => request.method === 'GET' && url.origin === self.location.origin && url.pathname.startsWith('/data/'),
  new CacheFirst({
    cacheName: DATA_CACHE,
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      // Static hosts answer unknown paths with the app's HTML — never store that as a data file.
      { cacheWillUpdate: async ({ response }) => (isHtml(response) ? null : response) },
      // Refresh a file 90 days after it was fetched; forget files not opened for that long.
      new ExpirationPlugin({ maxEntries: 40, maxAgeSeconds: 90 * DAY, purgeOnQuotaError: true }),
      // …but when the refresh cannot reach the network, an old copy beats no Bible at all.
      {
        handlerDidError: async ({ request }) => {
          const cache = await caches.open(DATA_CACHE);
          return cache.match(request, { ignoreVary: true });
        },
      },
    ],
  }),
);

// Client-side routes (/read/PSA/27, /journal/…) are all the same document.
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/api\//, /^\/data\//, /\/[^/?]+\.[^/?]+$/],
  }),
);

self.addEventListener('message', (event) => {
  const data = event.data as { type?: string } | null;
  // A new version only takes over when the page asks (the "Reload" toast).
  if (data?.type === 'SKIP_WAITING') void self.skipWaiting();
});

clientsClaim();

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith('selah-data-') && n !== DATA_CACHE).map((n) => caches.delete(n))))
      .catch(() => undefined),
  );
});

// ───────────────────────────── helpers ─────────────────────────────

async function windowClients(): Promise<WindowClient[]> {
  try {
    return [...(await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))];
  } catch {
    return [];
  }
}

async function setBadge(count: number | undefined): Promise<void> {
  if (count === undefined) return;
  try {
    const nav = self.navigator as WorkerNavigator & {
      setAppBadge?: (n?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    if (count > 0) await nav.setAppBadge?.(count);
    else await nav.clearAppBadge?.();
  } catch {
    /* badges are a nicety */
  }
}

function show(payload: Pick<PushPayload, 'title' | 'body' | 'url' | 'tag'>, extra: RichNotificationOptions = {}): Promise<void> {
  const options: RichNotificationOptions = {
    body: payload.body,
    tag: payload.tag,
    icon: ICON_URL,
    badge: BADGE_URL,
    // Same tag → the new one replaces the old one quietly instead of buzzing twice.
    renotify: false,
    data: { url: payload.url },
    ...extra,
  };
  return self.registration.showNotification(payload.title, options);
}

/** Today's reading as the stores last persisted it (all optional: keys may not exist yet). */
async function readToday(now: Date) {
  const [settings, daily] = await Promise.all([readPersisted<SettingsData>(SETTINGS_KEY), readPersisted<DailyData>(DAILY_KEY)]);
  const today = dayKey(now);
  const entry = daily?.days?.[today];
  return { settings, daily, today, entry, completed: Boolean(entry?.completedAt) };
}

async function readStreak(today: string) {
  const progress = await readPersisted<ProgressData>(PROGRESS_KEY);
  return Array.isArray(progress?.log) ? streaks(progress.log, today) : undefined;
}

async function postJson(path: string, body: unknown): Promise<boolean> {
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
    return res.ok && (res.headers.get('content-type') ?? '').includes('application/json');
  } catch {
    return false;
  }
}

// ───────────────────────────── push ─────────────────────────────

async function onPush(event: PushEvent): Promise<void> {
  let raw: unknown;
  try {
    raw = event.data?.json();
  } catch {
    raw = undefined; // not JSON: fall back to the default reminder text
  }
  const payload = parsePushPayload(raw);
  const now = new Date();
  try {
    const isDaily = payload.tag === DAILY_TAG;
    const [record, windows] = await Promise.all([readNotify(), windowClients()]);
    const forced = (record.forceUntil ?? 0) > now.getTime();
    const focused = windows.find((c) => c.visibilityState === 'visible' && c.focused);

    if (isDaily && focused && !forced) {
      // Selah is open in front of you: let the page say it softly instead of the system.
      focused.postMessage({ type: 'PUSH', payload });
      return;
    }

    let message: Pick<PushPayload, 'title' | 'body' | 'url' | 'tag'> = payload;
    let quiet = false;
    if (isDaily && !forced) {
      const { completed } = await readToday(now);
      if (completed) {
        // The server had not heard yet that today is done. Something must always be shown for a
        // push, so make it true and silent rather than a nudge towards a reading already read.
        message = { ...payload, title: 'Today’s reading is done', body: 'Nothing more to do today. Rest in it.' };
        quiet = true;
      }
    }

    await show(message, quiet ? { silent: true } : {});
    if (isDaily && !forced) await writeNotify((prev) => markShown(prev, 'daily', now, 'push'));
    if (forced) await writeNotify(({ forceUntil: _f, ...rest }) => rest);
    await setBadge(quiet ? 0 : (payload.badgeCount ?? (isDaily && !forced ? 1 : undefined)));
  } catch {
    // Whatever went wrong above, a push must never pass silently.
    await show(payload);
  }
}

self.addEventListener('push', (event) => {
  event.waitUntil(onPush(event));
});

async function openOrFocus(path: string): Promise<void> {
  const windows = await windowClients();
  const client = windows.find((c) => c.visibilityState === 'visible') ?? windows[0];
  if (client) {
    let target: WindowClient = client;
    try {
      target = (await client.focus()) ?? client;
    } catch {
      /* focus is only allowed right after a click; message it anyway */
    }
    target.postMessage({ type: 'NAVIGATE', url: path });
    return;
  }
  await self.clients.openWindow(new URL(path, self.location.origin).href);
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data as { url?: unknown } | null;
  event.waitUntil(Promise.all([openOrFocus(safePath(data?.url)), setBadge(0)]));
});

/** The push service rotated our subscription: make a new one with the stored key and tell the server. */
async function resubscribe(event: PushSubscriptionChangeEvent): Promise<void> {
  const record = await readNotify();
  const oldEndpoint = event.oldSubscription?.endpoint ?? record.pushEndpoint;
  let key = record.pushKey;
  let sub = event.newSubscription ?? (await self.registration.pushManager.getSubscription());
  if (!sub) {
    if (!key) {
      try {
        const res = await fetch('/api/push/config', { headers: { accept: 'application/json' }, cache: 'no-store' });
        key = parsePushConfig(await res.json()).publicKey ?? undefined;
      } catch {
        key = undefined;
      }
    }
    if (!key) return;
    sub = await self.registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(key),
    });
  }

  const now = new Date();
  const { settings, daily, today } = await readToday(now);
  if (!settings?.reminder?.enabled) {
    // Reminders were switched off in the meantime — do not keep a subscription nobody wants.
    await sub.unsubscribe().catch(() => false);
    if (oldEndpoint) await postJson('/api/push/unsubscribe', { endpoint: oldEndpoint });
    return;
  }
  const streak = await readStreak(today);
  let tz = 'UTC';
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    /* keep UTC */
  }
  const endpoint = sub.endpoint;
  const ok = await postJson('/api/push/subscribe', {
    subscription: sub.toJSON(),
    prefs: buildPushPrefs({ time: settings.reminder.time, eveningNudge: settings.reminder.eveningNudge, name: settings.name }, tz),
    state: buildPushState(daily?.days ?? {}, today, streak?.current ?? 0),
  });
  if (ok && oldEndpoint && oldEndpoint !== endpoint) await postJson('/api/push/unsubscribe', { endpoint: oldEndpoint });
  // Leave syncHash empty so the page re-syncs (and re-subscribes if this attempt failed) when it next opens.
  await writeNotify(({ syncHash: _h, syncAt: _a, ...prev }) => ({ ...prev, pushEndpoint: endpoint, ...(key ? { pushKey: key } : {}) }));
}

self.addEventListener('pushsubscriptionchange', (event) => {
  const e = event as PushSubscriptionChangeEvent;
  e.waitUntil(resubscribe(e).catch(() => undefined));
});

// ───────────────────────────── periodic background sync ─────────────────────────────

/**
 * Runs a couple of times a day in installed Chromium apps. If today's reading is still open, the
 * reminder time has passed and nothing has reminded yet today, remind now.
 */
async function backgroundCheck(): Promise<void> {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const now = new Date();
  const [{ settings, today, entry, completed }, record] = await Promise.all([readToday(now), readNotify()]);
  const reminder = settings?.reminder;
  if (!reminder?.enabled) return;

  const due = reminderDue({
    now,
    enabled: true,
    time: reminder.time,
    eveningNudge: Boolean(reminder.eveningNudge),
    completedToday: completed,
    record,
  });
  if (completed) await setBadge(0);
  if (!due) return;
  // Selah is on screen right now: the page's own check handles it.
  if ((await windowClients()).some((c) => c.visibilityState === 'visible')) return;

  const streak = await readStreak(today);
  const message = composeReminder({ kind: due, ref: refLabel(entry?.key), streak: streak?.current, atRisk: streak?.atRisk });
  await show({ ...message, url: '/', tag: DAILY_TAG });
  await writeNotify((prev) => markShown(prev, due, now, 'sync'));
  await setBadge(1);
}

self.addEventListener('periodicsync' as keyof ServiceWorkerGlobalScopeEventMap, (event) => {
  const e = event as ExtendableEvent & { tag?: string };
  if (e.tag === PERIODIC_TAG) e.waitUntil(backgroundCheck().catch(() => undefined));
});
