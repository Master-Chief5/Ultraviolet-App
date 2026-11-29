/**
 * The installable app: service-worker registration (production builds only), the update flow
 * ("A new version is ready" → Reload), install prompts, and navigation requests from the worker.
 *
 *   usePwa  { canInstall, standalone, installed, ios, updateReady, promptInstall(), applyUpdate() }
 *   initPwa()  — called once by the shell
 */
import { create } from 'zustand';
import { isIOS, isStandalone } from '@/lib/platform';
import { isNative } from '@/native/platform';
import { toast } from '@/ui';
import { navigateTo } from './navigate';

export { navigateTo } from './navigate';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform?: string }>;
}

export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

export interface PwaState {
  /** The browser offered an install prompt we can show (Chromium) */
  canInstall: boolean;
  /** Running as an installed app right now */
  standalone: boolean;
  /** Installed during this session (appinstalled fired) or running standalone */
  installed: boolean;
  /** iOS / iPadOS: no install prompt — "Share → Add to Home Screen" */
  ios: boolean;
  /** A new version has been downloaded and is waiting */
  updateReady: boolean;
  /** A service worker controls this page (offline ready) */
  offlineReady: boolean;
  promptInstall: () => Promise<InstallOutcome>;
  applyUpdate: () => void;
}

let deferred: BeforeInstallPromptEvent | null = null;
let waitingWorker: ServiceWorker | null = null;
let reloading = false;

const safeStandalone = () => (typeof window === 'undefined' ? false : isNative() || isStandalone());

export const usePwa = create<PwaState>()(() => ({
  canInstall: false,
  standalone: safeStandalone(),
  installed: safeStandalone(),
  ios: typeof navigator === 'undefined' ? false : isIOS(),
  updateReady: false,
  offlineReady: false,
  promptInstall: async () => {
    const event = deferred;
    if (!event) return 'unavailable';
    deferred = null;
    usePwa.setState({ canInstall: false });
    try {
      await event.prompt();
      const choice = await event.userChoice;
      if (choice.outcome === 'accepted') usePwa.setState({ installed: true });
      return choice.outcome;
    } catch {
      return 'unavailable';
    }
  },
  applyUpdate: () => {
    if (!waitingWorker) {
      window.location.reload();
      return;
    }
    reloading = true;
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    // If the controller never changes (the worker was already gone), reload anyway.
    setTimeout(() => window.location.reload(), 4000);
  },
}));

// Install prompts can fire before React mounts: listen from module load.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    usePwa.setState({ canInstall: true });
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    usePwa.setState({ canInstall: false, installed: true });
  });
}

function announceUpdate(worker: ServiceWorker): void {
  waitingWorker = worker;
  if (usePwa.getState().updateReady) return;
  usePwa.setState({ updateReady: true });
  toast('A new version of Selah is ready.', {
    duration: 20_000,
    action: { label: 'Reload', onClick: () => usePwa.getState().applyUpdate() },
  });
}

function watchRegistration(reg: ServiceWorkerRegistration): void {
  // Only a worker that replaces an existing one is an "update"; the first install is silent.
  if (reg.waiting && navigator.serviceWorker.controller) announceUpdate(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const next = reg.installing;
    if (!next) return;
    next.addEventListener('statechange', () => {
      if (next.state === 'installed' && navigator.serviceWorker.controller) announceUpdate(next);
    });
  });
  // Look for a new version when the app comes back to the foreground (at most hourly).
  let lastCheck = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - lastCheck < 60 * 60_000) return;
    lastCheck = Date.now();
    void reg.update().catch(() => undefined);
  });
}

let started = false;

/** Called once by the shell. Idempotent. */
export function initPwa(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  // The Android app ships its files inside the APK: no service worker, no install or update prompts.
  if (isNative()) return;

  const display = window.matchMedia?.('(display-mode: standalone)');
  display?.addEventListener?.('change', () => {
    const standalone = safeStandalone();
    usePwa.setState({ standalone, installed: usePwa.getState().installed || standalone });
  });

  if (!('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;

  // The worker asks us to open a route (a notification was tapped while Selah was open).
  sw.addEventListener('message', (event: MessageEvent) => {
    const data = event.data as { type?: string; url?: unknown } | null;
    if (data?.type === 'NAVIGATE' && typeof data.url === 'string') navigateTo(data.url);
  });

  sw.addEventListener('controllerchange', () => {
    usePwa.setState({ offlineReady: true });
    // Reload only when the person asked for the update — never on the first install's claim.
    if (!reloading) return;
    reloading = false;
    window.location.reload();
  });
  if (sw.controller) usePwa.setState({ offlineReady: true });

  if (!import.meta.env.PROD) return;
  const register = () => {
    sw.register('/sw.js', { scope: '/' })
      .then(watchRegistration)
      .catch(() => undefined);
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
