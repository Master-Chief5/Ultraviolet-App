/**
 * Google sign-in + cloud sync, client side. Data always lives on the device; when signed in, it is
 * merged with the account's copy on the Selah site (see ./doc.ts for the rules) so it appears on
 * every device. initSync() is called once by the shell.
 *
 * Triggers: sign-in, app start, the app becoming visible, coming back online, every few minutes
 * while visible, and ~4 s after any local change.
 */
import { whenHydrated } from '@/store';
import { isNative } from '@/native/platform';
import { toast } from '@/ui';
import { apiBase, siteOrigin, useAccount } from './account';
import { CloudError, httpApi, type CloudApi, type Session } from './api';
import { createSyncEngine, errorNote, type SyncOutcome } from './engine';
import { forgetGoogleSelection } from './google';
import { applyDoc, buildLocalDoc } from './local';
import { trackChanges, useSyncMeta } from './meta';
import { appAuthUrl, challengeFor, closeBrowser, listenForAppUrls, openInBrowser, parseAuthCallback, randomToken } from './native';

export { useAccount, parseSiteOrigin, siteOrigin, siteOriginFromFile } from './account';
export type { CloudUser, SyncStatus } from './account';
export type { SyncOutcome } from './engine';

const DEBOUNCE_MS = 4000;
const PERIOD_MS = 5 * 60_000;
const MIN_GAP_MS = 20_000;

const api: CloudApi = httpApi(apiBase);
const online = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false);

const engine = createSyncEngine({
  api,
  account: () => useAccount.getState(),
  patch: (p) => useAccount.getState().patch(p),
  signOut: (note) => useAccount.getState().signOutLocal(note),
  local: () => buildLocalDoc(),
  apply: (doc, local) => applyDoc(doc, local),
  now: () => new Date(),
  online,
});

let lastRun = 0;
let debounce: number | undefined;

/** Run a sync now (no-op when signed out or sync is off). */
export function syncNow(): Promise<SyncOutcome> {
  const s = useAccount.getState();
  if (!s.cloud.enabled || !s.token) return Promise.resolve({ ok: false, status: s.status });
  lastRun = Date.now();
  window.clearTimeout(debounce);
  return engine.sync().then((out) => {
    announce(out);
    return out;
  });
}

function maybeSync(): void {
  if (Date.now() - lastRun < MIN_GAP_MS) return;
  void syncNow();
}

// ───────────────────────────── first-sync announcements ─────────────────────────────

type FirstSyncListener = (out: SyncOutcome) => boolean;
const firstSyncListeners = new Set<FirstSyncListener>();

/** Handle the first sync after signing in (return true to suppress the default toast). */
export function onFirstSync(listener: FirstSyncListener): () => void {
  firstSyncListeners.add(listener);
  return () => firstSyncListeners.delete(listener);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export function arrivedLine(out: SyncOutcome): string | null {
  const a = out.arrived;
  if (!a) return null;
  const parts = [
    a.entries && plural(a.entries, 'reflection'),
    a.saved && plural(a.saved, 'saved verse'),
    a.chapters && plural(a.chapters, 'chapter'),
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

function announce(out: SyncOutcome): void {
  if (!out.ok || !out.first) return;
  for (const l of firstSyncListeners) if (l(out)) return;
  const line = arrivedLine(out);
  toast.success(line ? `From your account: ${line}` : 'Signed in. This device now syncs with your account.');
}

// ───────────────────────────── config ─────────────────────────────

let configChecked: Promise<void> | null = null;

/** Ask the site whether sync is set up (once per start, again after the site address changes). */
export function checkConfig(force = false): Promise<void> {
  if (configChecked && !force) return configChecked;
  configChecked = (async () => {
    const acc = useAccount.getState();
    if (apiBase() === null) {
      acc.patch({ status: 'off' });
      return;
    }
    try {
      const c = await api.config();
      const enabled = c.enabled && Boolean(c.googleClientId);
      acc.patch({ cloud: { enabled, clientId: enabled ? c.googleClientId : null } });
    } catch (err) {
      // Unreachable: keep the last known answer. Anything else (no API here): sync is off.
      if (!(err instanceof CloudError && err.status === 0)) acc.patch({ cloud: { enabled: false, clientId: null } });
    }
    const s = useAccount.getState();
    s.patch({ status: !s.cloud.enabled ? 'off' : s.token ? (online() ? 'idle' : 'offline') : 'signed-out' });
  })();
  return configChecked;
}

// ───────────────────────────── sign-in / out ─────────────────────────────

function friendly(err: unknown): string {
  if (err instanceof CloudError) {
    if (err.status === 0) return 'You seem to be offline. Connect and try again.';
    if (err.code === 'invalid-credential') return 'Google could not confirm the sign-in. Please try again.';
    if (err.code === 'invalid-code') return 'That sign-in link has expired. Please try again.';
    return errorNote(err);
  }
  return 'Sign-in did not work. Please try again.';
}

async function completeSignIn(s: Session): Promise<SyncOutcome> {
  useAccount.getState().patch({
    user: s.user,
    token: s.token,
    tokenExpiresAt: s.expiresAt,
    version: 0,
    firstSyncDone: false,
    pending: null,
    note: null,
    status: 'idle',
  });
  return syncNow();
}

/** Web: the ID token from Google's button. Throws an Error with a friendly message. */
export async function signInWithCredential(credential: string): Promise<SyncOutcome> {
  let s: Session;
  try {
    s = (await api.google(credential)) as Session;
  } catch (err) {
    throw new Error(friendly(err));
  }
  return completeSignIn(s);
}

/** /auth/app: sign in for the Android app and get a one-time code for it. */
export async function codeForApp(credential: string, app: { challenge: string; state: string }): Promise<string> {
  try {
    const r = (await api.google(credential, app)) as { code: string };
    return r.code;
  } catch (err) {
    throw new Error(friendly(err));
  }
}

/** Android: continue sign-in in the system browser. */
export async function startAppSignIn(): Promise<void> {
  const site = siteOrigin();
  if (!site) throw new Error('Add your Selah site address first.');
  const verifier = randomToken(32);
  const state = randomToken(16);
  useAccount.getState().patch({ pending: { verifier, state, createdAt: new Date().toISOString() } });
  await openInBrowser(appAuthUrl(site, await challengeFor(verifier), state));
}

async function handleAppUrl(url: string): Promise<void> {
  const acc = useAccount.getState();
  const r = parseAuthCallback(url, acc.pending);
  if (!r.ok) {
    if (r.reason !== 'not-ours' && r.reason !== 'no-pending') toast.error('That sign-in did not match. Please try again.');
    return;
  }
  const verifier = acc.pending!.verifier;
  acc.patch({ pending: null });
  void closeBrowser();
  try {
    await completeSignIn(await api.exchange(r.code, verifier));
  } catch (err) {
    toast.error(friendly(err));
  }
}

/** Sign out on this device. The data stays here and in the cloud. */
export function signOut(): void {
  useAccount.getState().signOutLocal(null);
  forgetGoogleSelection();
}

/** Delete the account's cloud copy, then sign out here (so this device does not upload it again). */
export async function deleteCloudCopy(): Promise<void> {
  const { token } = useAccount.getState();
  if (!token) return;
  try {
    await api.del(token);
  } catch (err) {
    if (!(err instanceof CloudError && err.status === 401)) throw new Error(friendly(err));
  }
  signOut();
}

// ───────────────────────────── init ─────────────────────────────

let started = false;

export function initSync(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  void (async () => {
    await whenHydrated();
    await Promise.all([useAccount.persist.rehydrate(), useSyncMeta.persist.rehydrate()]);
    trackChanges(() => {
      if (!useAccount.getState().token) return;
      window.clearTimeout(debounce);
      debounce = window.setTimeout(() => void syncNow(), DEBOUNCE_MS);
    });
    if (isNative()) void listenForAppUrls((url) => void handleAppUrl(url)).catch(() => undefined);
    await checkConfig();
    void syncNow();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') maybeSync();
    });
    window.addEventListener('online', () => void syncNow());
    window.addEventListener('offline', () => {
      if (useAccount.getState().token && useAccount.getState().cloud.enabled) useAccount.getState().patch({ status: 'offline' });
    });
    window.setInterval(() => {
      if (document.visibilityState === 'visible') maybeSync();
    }, PERIOD_MS);
  })();
}
