/**
 * The daily reminder, client side. The source of truth is settings.reminder in useSettings; this
 * module only OBSERVES the stores and keeps three delivery layers in step with it:
 *
 *   1. local  — a timer in the open (or backgrounded) page; toast when focused, system notification otherwise
 *   2. sync   — Periodic Background Sync ('selah-daily') where the browser offers it (see src/sw.ts)
 *   3. push   — server Web Push via /api/push/* when the reminder service is deployed (./push.ts)
 *
 * Every layer shows the reminder under the tag 'selah-daily' and records the day it reminded in the
 * shared IndexedDB record 'selah:notify', so a day never gets two reminders.
 *
 * Other screens never call the scheduling code: they flip settings.reminder and, for permission,
 * call requestNotificationPermission().
 */
import { useDaily, useProgress, useSettings, type DailyEntry, type SettingsState } from '@/store';
import { dayKey, msUntilMidnight, timeZone } from '@/lib/dates';
import { isNative } from '@/native/platform';
import { isIOS, isStandalone } from '@/lib/platform';
import { streaks } from '@/lib/stats';
import { toast } from '@/ui';
import { navigateTo } from '@/pwa/navigate';
import { readNotify, writeNotify } from './db';
import {
  BADGE_URL,
  DAILY_TAG,
  ICON_URL,
  PERIODIC_TAG,
  TEST_TAG,
  badgeWanted,
  buildPushPrefs,
  buildPushState,
  composeReminder,
  decideLocalAction,
  markShown,
  nextWake,
  rearmForNewTime,
  refLabel,
  type PermissionState_,
  type ReminderKind,
  type ReminderMessage,
} from './logic';
import {
  TEST_ID,
  capacitorAdapter,
  onAppResume,
  onNotificationTap,
  syncNativeReminders,
  type NotificationAdapter,
} from './native';
import {
  ensurePushSubscription,
  fetchPushConfig,
  pushCapable,
  registration,
  removePushSubscription,
  requestServerTest,
  syncPush,
} from './push';
import { setStatus, useReminderStatus } from './status';

export { useReminderStatus, arrivesWhenClosed } from './status';
export type { LayerState, ReminderStatus } from './status';
export { EVENING_TIME, eveningNudgeApplies, composeReminder } from './logic';

type RichNotificationOptions = NotificationOptions & { renotify?: boolean };

/** Wake at least this often while waiting, so device sleep or timer drift cannot make us late by much. */
const MAX_TIMER_MS = 15 * 60_000;

// ───────────────────────────── capability helpers (for Settings / Welcome) ─────────────────────────────

export interface NotificationSupport {
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  standalone: boolean;
  /** iOS Safari tab: Selah must be added to the Home Screen before it can notify */
  needsInstall: boolean;
  pushSupported: boolean;
}

export function notificationSupport(): NotificationSupport {
  if (typeof window === 'undefined') {
    return {
      supported: false,
      permission: 'unsupported',
      standalone: false,
      needsInstall: false,
      pushSupported: false,
    };
  }
  if (isNative()) {
    return {
      supported: true,
      permission: nativePermission,
      standalone: true,
      needsInstall: false,
      pushSupported: false,
    };
  }
  const supported = 'Notification' in window;
  const standalone = isStandalone();
  return {
    supported,
    permission: supported ? Notification.permission : 'unsupported',
    standalone,
    needsInstall: isIOS() && !standalone,
    pushSupported: pushCapable(),
  };
}

/** Show the browser's permission prompt (only call from a user gesture). Never throws. */
export async function requestNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (isNative()) {
    try {
      nativePermission = await nativeAdapter().requestPermission();
    } catch {
      /* keep the cached state */
    }
    setStatus({ permission: nativePermission });
    void replanNative();
    return nativePermission;
  }
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  let result: NotificationPermission = Notification.permission;
  if (result === 'default') {
    try {
      // Old Safari only supports the callback form.
      result = await new Promise<NotificationPermission>((resolve) => {
        const p = Notification.requestPermission(resolve);
        if (p && typeof p.then === 'function')
          p.then(resolve, () => resolve(Notification.permission));
      });
    } catch {
      result = Notification.permission;
    }
  }
  onPermissionMaybeChanged();
  return result;
}

/** Send a notification right now, through the strongest layer available. */
export async function sendTestNotification(): Promise<{
  ok: boolean;
  reason?: string;
  via?: 'push' | 'local';
}> {
  if (isNative()) return sendNativeTest();
  const support = notificationSupport();
  if (!support.supported) {
    return {
      ok: false,
      reason: support.needsInstall
        ? 'Add Selah to your Home Screen first, then open it from there.'
        : 'This browser cannot show notifications.',
    };
  }
  if (support.permission !== 'granted') {
    return {
      ok: false,
      reason:
        support.permission === 'denied'
          ? 'Notifications are blocked for Selah in your browser settings.'
          : 'Allow notifications first.',
    };
  }
  if (useReminderStatus.getState().push === 'active' && (await requestServerTest()))
    return { ok: true, via: 'push' };
  const shown = await showSystem(
    { title: 'A quiet test', body: 'This is how your daily reminder will arrive.' },
    { tag: TEST_TAG, url: '/settings#reminders' },
  );
  return shown
    ? { ok: true, via: 'local' }
    : {
        ok: false,
        reason: useReminderStatus.getState().lastError ?? 'The notification could not be shown.',
      };
}

// ───────────────────────────── showing things ─────────────────────────────

async function showSystem(
  msg: ReminderMessage,
  opts: { tag: string; url: string },
): Promise<boolean> {
  const options: RichNotificationOptions = {
    body: msg.body,
    tag: opts.tag,
    icon: ICON_URL,
    badge: BADGE_URL,
    renotify: false,
    data: { url: opts.url },
  };
  try {
    const reg = await registration();
    if (reg) {
      await reg.showNotification(msg.title, options);
      return true;
    }
    if (typeof Notification === 'undefined') return false;
    const n = new Notification(msg.title, options);
    n.onclick = () => {
      window.focus();
      navigateTo(opts.url);
      n.close();
    };
    return true;
  } catch (err) {
    setStatus({
      lastError: err instanceof Error ? err.message : 'The notification could not be shown.',
    });
    return false;
  }
}

type BadgeNavigator = Navigator & {
  setAppBadge?: (n?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};
let badgeOn: boolean | undefined;

function setBadge(on: boolean): void {
  if (badgeOn === on) return;
  badgeOn = on;
  const nav = navigator as BadgeNavigator;
  try {
    void (on ? nav.setAppBadge?.(1) : nav.clearAppBadge?.())?.catch(() => undefined);
  } catch {
    /* badges are a nicety */
  }
}

/** Close a reminder still sitting in the tray once the reading is done. */
async function closeShownReminders(): Promise<void> {
  try {
    const reg = await registration();
    const list = (await reg?.getNotifications({ tag: DAILY_TAG })) ?? [];
    for (const n of list) n.close();
  } catch {
    /* nothing to close */
  }
}

function todayEntry(now = new Date()): DailyEntry | undefined {
  return useDaily.getState().days[dayKey(now)];
}

function compose(kind: ReminderKind, now: Date): ReminderMessage {
  let entry = todayEntry(now);
  if (!entry && useSettings.getState().onboarded) {
    try {
      entry = useDaily.getState().ensureToday(dayKey(now));
    } catch {
      entry = undefined;
    }
  }
  const s = streaks(useProgress.getState().log, dayKey(now));
  return composeReminder({ kind, ref: refLabel(entry?.key), streak: s.current, atRisk: s.atRisk });
}

const foreground = () => document.visibilityState === 'visible' && document.hasFocus();

// ───────────────────────────── layer 1: local ─────────────────────────────

let running: Promise<void> | null = null;
let again = false;

/** Look at the clock and the stores; remind if a reminder is owed. Safe to call any time, as often as you like. */
export function checkNow(opts: { fromPush?: boolean } = {}): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = runCheck(opts)
    .catch(() => undefined)
    .finally(() => {
      running = null;
      if (again) {
        again = false;
        void checkNow();
      }
    });
  return running;
}

async function runCheck({ fromPush = false }: { fromPush?: boolean }): Promise<void> {
  const settings = useSettings.getState();
  const r = settings.reminder;
  const now = new Date();
  const completedToday = Boolean(todayEntry(now)?.completedAt);
  setBadge(
    settings.onboarded && badgeWanted({ now, enabled: r.enabled, time: r.time, completedToday }),
  );
  if (!r.enabled || !settings.onboarded) return;

  const record = await readNotify();
  const status = useReminderStatus.getState();
  const action = decideLocalAction({
    now,
    enabled: r.enabled,
    time: r.time,
    eveningNudge: r.eveningNudge,
    completedToday,
    record,
    permission: typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
    foreground: foreground(),
    pushActive: status.push === 'active',
    onToday: window.location.pathname === '/',
    fromPush,
  });
  if (action.type === 'none') return;

  if (action.type === 'ack') {
    await writeNotify((prev) => markShown(prev, action.kind, now, 'page'));
    return;
  }
  const msg = compose(action.kind, now);
  if (action.type === 'toast') {
    toast(`${msg.title} · ${msg.body}`, {
      duration: 9000,
      action: { label: 'Begin', onClick: () => navigateTo('/') },
    });
  } else if (!(await showSystem(msg, { tag: DAILY_TAG, url: '/' }))) {
    return;
  }
  await writeNotify((prev) => markShown(prev, action.kind, now, 'page'));
  setStatus({ lastShownAt: now.getTime() });
}

let timer: ReturnType<typeof setTimeout> | undefined;

function schedule(): void {
  if (timer) clearTimeout(timer);
  timer = undefined;
  const { reminder, onboarded } = useSettings.getState();
  const now = new Date();
  const wake = onboarded ? nextWake(now, reminder) : null;
  if (!wake) {
    setStatus({ local: 'off', nextAt: undefined });
    return;
  }
  const delay = Math.max(1000, Math.min(wake.getTime() - now.getTime() + 500, MAX_TIMER_MS));
  timer = setTimeout(() => {
    void checkNow();
    schedule();
  }, delay);
  setStatus({ local: 'active', nextAt: wake.getTime() });
}

// ───────────────────────────── layers 2 + 3 ─────────────────────────────

type PeriodicSyncManager = {
  register: (tag: string, opts?: { minInterval?: number }) => Promise<void>;
  unregister: (tag: string) => Promise<void>;
};

async function reconcilePeriodic(): Promise<void> {
  const reg = await registration();
  const ps = (
    reg as (ServiceWorkerRegistration & { periodicSync?: PeriodicSyncManager }) | undefined
  )?.periodicSync;
  if (!ps) {
    setStatus({ periodic: 'unavailable' });
    return;
  }
  const { enabled } = useSettings.getState().reminder;
  if (!enabled) {
    await ps.unregister(PERIODIC_TAG).catch(() => undefined);
    setStatus({ periodic: 'off' });
    return;
  }
  try {
    const perm = await navigator.permissions.query({
      name: 'periodic-background-sync' as PermissionName,
    });
    if (perm.state !== 'granted') {
      setStatus({ periodic: 'unavailable' });
      return;
    }
    await ps.register(PERIODIC_TAG, { minInterval: 12 * 60 * 60_000 });
    setStatus({ periodic: 'active' });
  } catch {
    setStatus({ periodic: 'unavailable' });
  }
}

function pushPayload() {
  const s = useSettings.getState();
  const today = dayKey();
  const prefs = buildPushPrefs(
    { time: s.reminder.time, eveningNudge: s.reminder.eveningNudge, name: s.name },
    timeZone(),
  );
  const streak = streaks(useProgress.getState().log, today).current;
  return { prefs, state: buildPushState(useDaily.getState().days, today, streak) };
}

function setPushFlag(on: boolean): void {
  const { reminder, updateReminder } = useSettings.getState();
  if (reminder.push !== on) updateReminder({ push: on });
}

async function reconcilePush(forceSync = false): Promise<void> {
  const s = useSettings.getState();
  if (!s.reminder.enabled || !s.onboarded) {
    if (s.reminder.push || (await readNotify()).pushEndpoint) await removePushSubscription();
    setPushFlag(false);
    setStatus({ push: 'off' });
    return;
  }
  if (!pushCapable() || !(await registration())) {
    setPushFlag(false);
    setStatus({ push: 'unavailable' });
    return;
  }
  if (Notification.permission !== 'granted') {
    setPushFlag(false);
    setStatus({ push: Notification.permission === 'denied' ? 'denied' : 'pending' });
    return;
  }
  const { prefs, state } = pushPayload();
  const record = await readNotify();
  if (s.reminder.push && record.pushEndpoint) {
    const config = await fetchPushConfig();
    const keyChanged = config.enabled && config.publicKey !== record.pushKey;
    if (!keyChanged) {
      const res = await syncPush(prefs, state, forceSync);
      if (res === 'ok' || res === 'skipped') {
        setStatus({ push: 'active', lastError: undefined });
        return;
      }
      if (res === 'failed') {
        // The server may still deliver, but we cannot be sure: let the local layers stay on duty too.
        setStatus({
          push: 'error',
          lastError: 'The reminder service could not be reached just now.',
        });
        return;
      }
    }
  }
  const outcome = await ensurePushSubscription(prefs, state, forceSync);
  setPushFlag(outcome === 'active');
  setStatus({ push: outcome });
}

let queue: Promise<void> = Promise.resolve();
function enqueue(task: () => Promise<void>): Promise<void> {
  queue = queue.then(task).catch(() => undefined);
  return queue;
}

function reconcile(forceSync = false): Promise<void> {
  return enqueue(async () => {
    await reconcilePeriodic();
    await reconcilePush(forceSync);
  });
}

// ───────────────────────────── observing ─────────────────────────────

let lastPermission: NotificationPermission | 'unsupported' | undefined;

function onPermissionMaybeChanged(): void {
  const p = typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
  setStatus({ permission: p });
  if (lastPermission !== undefined && p !== lastPermission) void reconcile();
  lastPermission = p;
}

function onWake(): void {
  if (document.visibilityState !== 'visible') return;
  onPermissionMaybeChanged();
  schedule();
  void checkNow();
}

function onSettings(next: SettingsState, prev: SettingsState): void {
  if (isNative()) {
    if (next.reminder !== prev.reminder || next.onboarded !== prev.onboarded) void replanNative();
    return;
  }
  const a = next.reminder;
  const b = prev.reminder;
  const onboardedChanged = next.onboarded !== prev.onboarded;
  const enabledChanged = a.enabled !== b.enabled;
  const timeChanged = a.time !== b.time;
  const prefsChanged = timeChanged || a.eveningNudge !== b.eveningNudge || next.name !== prev.name;
  if (!enabledChanged && !prefsChanged && !onboardedChanged) return;

  void (async () => {
    if ((timeChanged || (enabledChanged && a.enabled)) && a.enabled) {
      const now = new Date();
      await writeNotify((r) => rearmForNewTime(r, a.time, now));
    }
    schedule();
    void checkNow();
  })();
  if (enabledChanged || onboardedChanged) void reconcile(true);
  else if (a.push && a.enabled) void enqueue(() => reconcilePush(true));
}

function onDaily(
  next: { days: Record<string, DailyEntry> },
  prev: { days: Record<string, DailyEntry> },
): void {
  if (next.days === prev.days) return;
  const today = dayKey();
  const n = next.days[today];
  const p = prev.days[today];
  if (n?.key === p?.key && n?.completedAt === p?.completedAt) return;
  if (isNative()) {
    void replanNative();
    return;
  }
  if (n?.completedAt && !p?.completedAt) void closeShownReminders();
  void checkNow();
  // Tell the server what today holds, so it names the passage — and stays quiet once it is read.
  if (useSettings.getState().reminder.push) void enqueue(() => reconcilePush(false));
}

function onWorkerMessage(event: MessageEvent): void {
  const data = event.data as {
    type?: string;
    payload?: { tag?: string; title?: string; body?: string };
  } | null;
  if (data?.type !== 'PUSH') return;
  if (data.payload?.tag === DAILY_TAG) void checkNow({ fromPush: true });
  else if (data.payload?.title)
    toast(data.payload.body ? `${data.payload.title} · ${data.payload.body}` : data.payload.title);
}

let started = false;

/** Called once by the shell after the stores have hydrated. Idempotent. */
export function initNotifications(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  if (isNative()) {
    initNative();
    return;
  }

  onPermissionMaybeChanged();
  schedule();
  void checkNow();
  void reconcile();

  document.addEventListener('visibilitychange', onWake);
  window.addEventListener('focus', onWake);
  window.addEventListener('pageshow', onWake);
  useSettings.subscribe(onSettings);
  useDaily.subscribe(onDaily);
  try {
    navigator.serviceWorker?.addEventListener('message', onWorkerMessage);
    // On a first visit the worker registers after we start: set up sync and push once it is ready.
    if (!navigator.serviceWorker?.controller)
      void navigator.serviceWorker?.ready.then(() => reconcile());
  } catch {
    /* no service worker */
  }
  try {
    void navigator.permissions
      ?.query({ name: 'notifications' })
      .then((status) => {
        status.onchange = onPermissionMaybeChanged;
      })
      .catch(() => undefined);
  } catch {
    /* permissions API missing */
  }

  // A tiny hook for tests and debugging: run the reminder check immediately.
  (window as Window & { __selahNotify?: unknown }).__selahNotify = {
    check: () => checkNow(),
    reconcile: () => reconcile(true),
    status: () => useReminderStatus.getState(),
  };
}

// ───────────────────────────── native (Android app) ─────────────────────────────

/** Last known notification permission on native; kept fresh on start and resume so notificationSupport() stays synchronous. */
let nativePermission: PermissionState_ = 'default';
let adapter: NotificationAdapter | undefined;
const nativeAdapter = () => (adapter ??= capacitorAdapter());

async function refreshNativePermission(): Promise<void> {
  try {
    nativePermission = await nativeAdapter().permission();
  } catch {
    /* keep the cached state */
  }
  setStatus({ permission: nativePermission });
}

let midnight: ReturnType<typeof setTimeout> | undefined;

/** Re-plan the scheduled reminders from the stores. Serialised; safe to call as often as you like. */
function replanNative(): Promise<void> {
  return enqueue(async () => {
    const s = useSettings.getState();
    const now = new Date();
    const today = dayKey(now);
    const days = useDaily.getState().days;
    const st = streaks(useProgress.getState().log, today);
    try {
      const res = await syncNativeReminders(nativeAdapter(), {
        now,
        reminder: s.reminder,
        onboarded: s.onboarded,
        permission: nativePermission,
        completedDays: Object.keys(days).filter((d) => days[d]?.completedAt),
        todayRef: refLabel(days[today]?.key),
        streak: st.current,
        atRisk: st.atRisk,
      });
      const on = s.reminder.enabled && s.onboarded;
      setStatus({
        native: !on
          ? 'off'
          : nativePermission === 'granted'
            ? 'active'
            : nativePermission === 'denied'
              ? 'denied'
              : 'pending',
        local: on && res.next ? 'active' : 'off',
        nextAt: res.next?.getTime(),
        lastError: undefined,
      });
    } catch (err) {
      setStatus({
        native: 'error',
        lastError: err instanceof Error ? err.message : 'Reminders could not be scheduled.',
      });
    }
    // The day rolls over: plan again just after midnight.
    if (midnight) clearTimeout(midnight);
    midnight = setTimeout(() => void replanNative(), msUntilMidnight(new Date()) + 5000);
  });
}

async function sendNativeTest(): Promise<{ ok: boolean; reason?: string; via?: 'local' }> {
  await refreshNativePermission();
  if (nativePermission !== 'granted') {
    return {
      ok: false,
      reason:
        nativePermission === 'denied'
          ? 'Notifications are turned off for Selah in Android settings.'
          : 'Allow notifications first.',
    };
  }
  try {
    const a = nativeAdapter();
    await a.ensureChannel();
    await a.schedule([
      {
        id: TEST_ID,
        title: 'A quiet test',
        body: 'This is how your daily reminder will arrive.',
        url: '/settings#reminders',
      },
    ]);
    return { ok: true, via: 'local' };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : 'The notification could not be shown.',
    };
  }
}

function initNative(): void {
  setStatus({ periodic: 'unavailable', push: 'unavailable', serverReady: false });
  const wake = () => {
    void refreshNativePermission().then(() => replanNative());
  };
  wake();
  void onAppResume(wake).catch(() => undefined);
  void onNotificationTap((url) => navigateTo(url)).catch(() => undefined);
  useSettings.subscribe(onSettings);
  useDaily.subscribe(onDaily);
}
