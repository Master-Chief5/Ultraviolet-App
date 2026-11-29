/**
 * Google sign-in from the Android app. Google does not allow sign-in inside an app's WebView, so
 * the app opens `${site}/auth/app?challenge=…&state=…` in the system browser (@capacitor/browser).
 * The page signs in with Google and returns through selah://auth?code=…&state=…, which arrives
 * here via @capacitor/app's appUrlOpen; the code is exchanged together with the verifier.
 * The verifier and state are persisted, because Android may stop the app while the browser is open.
 */
import type { PendingAppSignIn } from './account';

const b64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function randomToken(bytes = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function challengeFor(verifier: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

export function appAuthUrl(site: string, challenge: string, state: string): string {
  return `${site}/auth/app?${new URLSearchParams({ challenge, state })}`;
}

/** Pending sign-ins older than this are ignored. */
export const PENDING_TTL_MS = 15 * 60_000;

export type CallbackResult = { ok: true; code: string } | { ok: false; reason: 'not-ours' | 'no-pending' | 'state-mismatch' | 'no-code' };

/** Checks a deep link against the pending sign-in. */
export function parseAuthCallback(url: string, pending: PendingAppSignIn | null, now = Date.now()): CallbackResult {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { ok: false, reason: 'not-ours' };
  }
  if (u.protocol !== 'selah:' || (u.host || u.pathname.replace(/^\/+/, '')) !== 'auth') return { ok: false, reason: 'not-ours' };
  if (!pending || now - Date.parse(pending.createdAt) > PENDING_TTL_MS) return { ok: false, reason: 'no-pending' };
  if (u.searchParams.get('state') !== pending.state) return { ok: false, reason: 'state-mismatch' };
  const code = u.searchParams.get('code');
  return code ? { ok: true, code } : { ok: false, reason: 'no-code' };
}

export async function openInBrowser(url: string): Promise<void> {
  const { Browser } = await import('@capacitor/browser');
  await Browser.open({ url });
}

export async function closeBrowser(): Promise<void> {
  try {
    const { Browser } = await import('@capacitor/browser');
    await Browser.close();
  } catch {
    /* already closed (Android may not support close) */
  }
}

/** Calls `handle` for deep links: the one that launched the app, and every later one. */
export async function listenForAppUrls(handle: (url: string) => void): Promise<void> {
  const { App } = await import('@capacitor/app');
  await App.addListener('appUrlOpen', ({ url }) => handle(url));
  const launch = await App.getLaunchUrl();
  if (launch?.url) handle(launch.url);
}
