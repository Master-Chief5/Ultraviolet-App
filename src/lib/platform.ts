/** Small wrappers over device capabilities that fail soft everywhere. */
import { useSettings } from '@/store/settings';

/** A light haptic tick where supported (and enabled in Settings). */
export function haptic(pattern: number | number[] = 10): void {
  try {
    if (!useSettings.getState().haptics) return;
    navigator.vibrate?.(pattern);
  } catch {
    /* unsupported */
  }
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/** Share via the native share sheet; falls back to copying. Returns how it was delivered. */
export async function shareText(data: { title?: string; text: string; url?: string }): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  try {
    if (navigator.share) {
      await navigator.share(data);
      return 'shared';
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
  }
  return (await copyText(data.url ? `${data.text}\n${data.url}` : data.text)) ? 'copied' : 'failed';
}

/** Running as an installed app (home screen / standalone window)? */
export function isStandalone(): boolean {
  try {
    return (
      matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true
    );
  } catch {
    return false;
  }
}

export function isIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
