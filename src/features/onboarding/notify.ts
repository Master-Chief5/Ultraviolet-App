/**
 * The one thing the welcome flow asks the browser for: permission to show notifications.
 * This is deliberately tiny and local — the notifications module watches settings.reminder and
 * takes over scheduling from there.
 */
import { isIOS, isStandalone } from '@/lib/platform';
import { outcomeFromPermission, reminderSupport, type PermissionOutcome, type ReminderSupport } from './logic';

function hasNotificationApi(): boolean {
  try {
    return typeof window !== 'undefined' && 'Notification' in window && typeof Notification.requestPermission === 'function';
  } catch {
    return false;
  }
}

/** Can this device be asked right now? */
export function currentReminderSupport(): ReminderSupport {
  return reminderSupport({ ios: isIOS(), standalone: isStandalone(), hasNotification: hasNotificationApi() });
}

/**
 * Ask for notification permission. Never throws: unsupported browsers, insecure contexts and
 * odd webviews all resolve to 'unsupported'. Handles the old callback-style Safari signature.
 */
export async function askNotificationPermission(): Promise<PermissionOutcome> {
  if (!hasNotificationApi()) return 'unsupported';
  try {
    if (Notification.permission === 'granted') return 'granted';
    if (Notification.permission === 'denied') return 'denied';
    const result = await new Promise<NotificationPermission>((resolve, reject) => {
      try {
        const maybe = Notification.requestPermission(resolve) as Promise<NotificationPermission> | undefined;
        if (maybe && typeof maybe.then === 'function') maybe.then(resolve, reject);
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
    return outcomeFromPermission(result);
  } catch {
    return 'unsupported';
  }
}
