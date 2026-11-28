/**
 * The one thing the welcome flow asks the browser for: permission to show notifications.
 * A thin adapter over the notifications module (which also watches settings.reminder and takes
 * over scheduling from there), mapped onto the welcome flow's own outcome vocabulary.
 */
import { notificationSupport, requestNotificationPermission } from '@/notifications';
import { isIOS } from '@/lib/platform';
import {
  outcomeFromPermission,
  reminderSupport,
  type PermissionOutcome,
  type ReminderSupport,
} from './logic';

/** Can this device be asked right now? */
export function currentReminderSupport(): ReminderSupport {
  const s = notificationSupport();
  return reminderSupport({ ios: isIOS(), standalone: s.standalone, hasNotification: s.supported });
}

/** Ask for notification permission. Never throws; unsupported browsers resolve to 'unsupported'. */
export async function askNotificationPermission(): Promise<PermissionOutcome> {
  try {
    return outcomeFromPermission(await requestNotificationPermission());
  } catch {
    return 'unsupported';
  }
}
