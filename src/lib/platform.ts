/** Small wrappers over device capabilities that fail soft everywhere. */
import { useSettings } from '@/store/settings';
import { isNative } from '@/native/platform';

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
export async function shareText(data: {
  title?: string;
  text: string;
  url?: string;
}): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  if (isNative()) {
    try {
      const { Share } = await import('@capacitor/share');
      await Share.share({
        title: data.title,
        text: data.text,
        url: data.url,
        dialogTitle: data.title,
      });
      return 'shared';
    } catch (err) {
      if (/cancel/i.test(err instanceof Error ? err.message : String(err))) return 'cancelled';
    }
    return (await copyText(data.url ? `${data.text}\n${data.url}` : data.text))
      ? 'copied'
      : 'failed';
  }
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
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

/**
 * Save a text file the person asked for (backup, journal export).
 * Web: a normal download. Android app: written to the app's cache and handed to the share sheet,
 * so it can be saved to Files or Drive, or sent. Resolves to how it went.
 */
export async function saveTextFile(
  name: string,
  text: string,
  mime: string,
): Promise<'saved' | 'shared' | 'cancelled'> {
  if (isNative()) {
    const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([
      import('@capacitor/filesystem'),
      import('@capacitor/share'),
    ]);
    const { uri } = await Filesystem.writeFile({
      path: name,
      data: text,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    try {
      await Share.share({ title: name, files: [uri], dialogTitle: 'Save or send' });
      return 'shared';
    } catch (err) {
      if (/cancel/i.test(err instanceof Error ? err.message : String(err))) return 'cancelled';
      throw err;
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return 'saved';
}
