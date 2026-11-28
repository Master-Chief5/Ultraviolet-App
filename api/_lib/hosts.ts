/**
 * Push services we accept subscriptions for. A subscription endpoint must be an https URL whose
 * hostname equals one of these or ends with "." + one of them. Add a line to support another service.
 *
 * - fcm.googleapis.com                 Chrome, Edge-on-Android, Opera, Samsung Internet (FCM)
 * - android.googleapis.com             legacy GCM-era Chrome endpoints still seen on old installs
 * - updates.push.services.mozilla.com  Firefox (autopush)
 * - notify.windows.com                 Edge on Windows (WNS, e.g. wns2-by3p.notify.windows.com)
 * - push.apple.com                     Safari / iOS home-screen web apps (web.push.apple.com)
 */
export const PUSH_HOST_SUFFIXES: readonly string[] = [
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'notify.windows.com',
  'push.apple.com',
];

export function isAllowedPushHost(hostname: string, suffixes: readonly string[] = PUSH_HOST_SUFFIXES): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  return suffixes.some((s) => h === s || h.endsWith(`.${s}`));
}
