/** Are we running inside the Android app (Capacitor's native shell) rather than a browser? */
import { Capacitor } from '@capacitor/core';

let cached: boolean | undefined;

export function isNative(): boolean {
  if (cached === undefined) {
    try {
      cached = Capacitor.isNativePlatform();
    } catch {
      cached = false;
    }
  }
  return cached;
}
