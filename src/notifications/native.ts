/**
 * The native delivery layer (Android app). Replaces the web layers when isNative(): reminders are
 * scheduled ahead as local notifications through @capacitor/local-notifications, so they arrive
 * even when Selah is closed. Planning is pure (./plan.ts); the plugin sits behind a tiny adapter so
 * the orchestration is unit-tested against a fake.
 */
import type { PermissionState_ } from './logic';
import {
  planNativeReminders,
  isReminderId,
  type PlanInput,
  type PlannedNotification,
} from './plan';

export const CHANNEL_ID = 'selah-daily';
export const TEST_ID = 1;

export interface NotificationAdapter {
  permission(): Promise<PermissionState_>;
  requestPermission(): Promise<PermissionState_>;
  ensureChannel(): Promise<void>;
  pendingIds(): Promise<number[]>;
  schedule(
    items: { id: number; at?: Date; title: string; body: string; url: string }[],
  ): Promise<void>;
  cancel(ids: number[]): Promise<void>;
  /** Clear already-shown notifications with these ids from the tray */
  removeDelivered(ids: number[]): Promise<void>;
}

export interface SyncResult {
  scheduled: PlannedNotification[];
  cancelled: number[];
  next?: Date;
}

/** Bring the system's pending reminders in line with the plan. */
export async function syncNativeReminders(
  adapter: NotificationAdapter,
  input: Omit<PlanInput, 'pending' | 'active'> & {
    onboarded: boolean;
    permission: PermissionState_;
  },
): Promise<SyncResult> {
  const pending = (await adapter.pendingIds()).filter(isReminderId);
  const plan = planNativeReminders({
    ...input,
    active: input.onboarded && input.permission === 'granted',
    pending,
  });
  if (plan.cancel.length) {
    await adapter.cancel(plan.cancel);
    await adapter.removeDelivered(plan.cancel);
  }
  if (plan.schedule.length) {
    await adapter.ensureChannel();
    await adapter.schedule(
      plan.schedule.map((p) => ({ id: p.id, at: p.at, title: p.title, body: p.body, url: '/' })),
    );
  }
  return { scheduled: plan.schedule, cancelled: plan.cancel, next: plan.schedule[0]?.at };
}

const toPermission = (display: string | undefined): PermissionState_ =>
  display === 'granted' ? 'granted' : display === 'denied' ? 'denied' : 'default';

/** The real adapter, over @capacitor/local-notifications (loaded lazily, native only). */
export function capacitorAdapter(): NotificationAdapter {
  // Resolve to the module, never to the plugin itself: a Capacitor plugin is a Proxy, and a promise
  // resolving with it would call its (non-existent) "then" method.
  const mod = () => import('@capacitor/local-notifications');
  let channelReady = false;
  return {
    permission: async () =>
      toPermission((await (await mod()).LocalNotifications.checkPermissions()).display),
    requestPermission: async () =>
      toPermission((await (await mod()).LocalNotifications.requestPermissions()).display),
    ensureChannel: async () => {
      if (channelReady) return;
      await (
        await mod()
      ).LocalNotifications.createChannel({
        id: CHANNEL_ID,
        name: 'Daily reading',
        description: 'Your daily reminder and the evening nudge',
        importance: 3,
        visibility: 1,
      });
      channelReady = true;
    },
    pendingIds: async () =>
      (await (await mod()).LocalNotifications.getPending()).notifications.map((n) => n.id),
    schedule: async (items) => {
      const ln = (await mod()).LocalNotifications;
      await ln.schedule({
        notifications: items.map((n) => ({
          id: n.id,
          title: n.title,
          body: n.body,
          channelId: CHANNEL_ID,
          smallIcon: 'ic_stat_selah',
          iconColor: '#f8b65e',
          extra: { url: n.url },
          // Inexact on purpose: no exact-alarm permission, no settings screen.
          isExactNotification: false,
          schedule: n.at ? { at: n.at, allowWhileIdle: true } : undefined,
        })),
      });
    },
    cancel: async (ids) => {
      if (ids.length)
        await (await mod()).LocalNotifications.cancel({ notifications: ids.map((id) => ({ id })) });
    },
    removeDelivered: async (ids) => {
      const ln = (await mod()).LocalNotifications;
      const shown = (await ln.getDeliveredNotifications()).notifications.filter((n) =>
        ids.includes(n.id),
      );
      if (shown.length) await ln.removeDeliveredNotifications({ notifications: shown });
    },
  };
}

/** Listen for taps on our notifications; calls back with the path to open. */
export async function onNotificationTap(open: (url: string) => void): Promise<void> {
  const { LocalNotifications } = await import('@capacitor/local-notifications');
  await LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
    const url = (action.notification.extra as { url?: unknown } | undefined)?.url;
    open(typeof url === 'string' ? url : '/');
  });
}

/** Run when the app returns to the foreground. */
export async function onAppResume(run: () => void): Promise<void> {
  const { App } = await import('@capacitor/app');
  await App.addListener('appStateChange', ({ isActive }) => {
    if (isActive) run();
  });
}
