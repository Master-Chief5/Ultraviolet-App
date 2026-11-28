/**
 * Layer 3: server Web Push. Everything here is fail-soft — a missing reminder service (404, HTML from
 * a static host, offline, bad JSON) simply means "push unavailable" and the local layers carry on.
 *
 * Contract (api/):
 *   GET  /api/push/config       → { enabled, publicKey }
 *   POST /api/push/subscribe    { subscription, prefs, state } → { ok: true, id }
 *   POST /api/push/sync         { endpoint, prefs?, state }    → { ok: true } | 404 { ok: false, error: 'unknown-subscription' }
 *   POST /api/push/unsubscribe  { endpoint }                   → { ok: true }
 *   POST /api/push/test         { endpoint }                   → { ok: true }
 */
import { readNotify, writeNotify } from './db';
import {
  PUSH_UNAVAILABLE,
  parsePushConfig,
  sameServerKey,
  urlBase64ToUint8Array,
  type PushConfig,
  type PushPrefs,
  type PushState,
} from './logic';
import { setStatus } from './status';

const TIMEOUT_MS = 10_000;
/** Re-send unchanged prefs/state at most this often (keeps the server's "last seen" fresh). */
export const RESYNC_MS = 4 * 60 * 60_000;

interface JsonResult {
  status: number;
  ok: boolean;
  body: Record<string, unknown> | null;
}

/** fetch → JSON, treating anything that is not a JSON response as unavailable (status 0). */
async function requestJson(
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<JsonResult> {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), TIMEOUT_MS) : undefined;
  try {
    const res = await fetch(path, {
      method: init?.method ?? 'GET',
      headers:
        init?.body !== undefined
          ? { 'content-type': 'application/json', accept: 'application/json' }
          : { accept: 'application/json' },
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
      credentials: 'same-origin',
      signal: ctrl?.signal,
    });
    if (!(res.headers.get('content-type') ?? '').includes('json'))
      return { status: 0, ok: false, body: null };
    const body = (await res.json().catch(() => null)) as unknown;
    const obj =
      typeof body === 'object' && body !== null && !Array.isArray(body)
        ? (body as Record<string, unknown>)
        : null;
    return { status: res.status, ok: res.ok && obj?.ok !== false, body: obj };
  } catch {
    return { status: 0, ok: false, body: null };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

let configCache: { at: number; value: PushConfig } | undefined;
let configInFlight: Promise<PushConfig> | undefined;

/** The reminder service's config: cached for 30 minutes, one request at a time. */
export function fetchPushConfig(fresh = false): Promise<PushConfig> {
  if (!fresh && configCache && Date.now() - configCache.at < 30 * 60_000)
    return Promise.resolve(configCache.value);
  configInFlight ??= requestJson('/api/push/config')
    .then((r) => {
      const value = r.status === 200 ? parsePushConfig(r.body) : PUSH_UNAVAILABLE;
      configCache = { at: Date.now(), value };
      setStatus({ serverReady: value.enabled });
      return value;
    })
    .finally(() => {
      configInFlight = undefined;
    });
  return configInFlight;
}

export function pushCapable(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    typeof Notification !== 'undefined'
  );
}

/** The active service worker registration, or undefined (dev server, unsupported, still failing to install). */
export async function registration(): Promise<ServiceWorkerRegistration | undefined> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return undefined;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return undefined;
    if (reg.active) return reg;
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 8000)),
    ]);
  } catch {
    return undefined;
  }
}

export type PushOutcome = 'active' | 'unavailable' | 'denied' | 'error';

const fingerprint = (prefs: PushPrefs, state: PushState) => JSON.stringify([prefs, state]);

/**
 * Make sure this device has a push subscription the server knows about.
 * Reuses an existing subscription; replaces it when the server's key changed.
 */
export async function ensurePushSubscription(
  prefs: PushPrefs,
  state: PushState,
  freshConfig = false,
): Promise<PushOutcome> {
  if (!pushCapable()) return 'unavailable';
  if (Notification.permission !== 'granted')
    return Notification.permission === 'denied' ? 'denied' : 'unavailable';
  const config = await fetchPushConfig(freshConfig);
  if (!config.enabled || !config.publicKey) return 'unavailable';
  const reg = await registration();
  if (!reg?.pushManager) return 'unavailable';

  try {
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameServerKey(sub.options?.applicationServerKey ?? null, config.publicKey)) {
      const old = sub.endpoint;
      await sub.unsubscribe().catch(() => false);
      void requestJson('/api/push/unsubscribe', { method: 'POST', body: { endpoint: old } });
      sub = null;
    }
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(config.publicKey),
      });
    }
    const r = await requestJson('/api/push/subscribe', {
      method: 'POST',
      body: { subscription: sub.toJSON(), prefs, state },
    });
    if (!r.ok) {
      setStatus({
        lastError:
          r.status === 0
            ? 'The reminder service could not be reached.'
            : `The reminder service said no (${r.status}).`,
      });
      return r.status === 0 ? 'unavailable' : 'error';
    }
    const endpoint = sub.endpoint;
    const key = config.publicKey;
    await writeNotify((prev) => ({
      ...prev,
      pushKey: key,
      pushEndpoint: endpoint,
      syncHash: fingerprint(prefs, state),
      syncAt: Date.now(),
    }));
    setStatus({ lastError: undefined });
    return 'active';
  } catch (err) {
    setStatus({
      lastError:
        err instanceof Error
          ? `Push subscription failed: ${err.message}`
          : 'Push subscription failed.',
    });
    return 'error';
  }
}

/**
 * Tell the server about new prefs/state. Returns 'resubscribe' when the server has forgotten us.
 * Skips the request when nothing changed and the last sync is recent (unless forced).
 */
export async function syncPush(
  prefs: PushPrefs,
  state: PushState,
  force = false,
): Promise<'ok' | 'skipped' | 'resubscribe' | 'failed'> {
  const record = await readNotify();
  if (!record.pushEndpoint) return 'resubscribe';
  const hash = fingerprint(prefs, state);
  if (!force && record.syncHash === hash && Date.now() - (record.syncAt ?? 0) < RESYNC_MS)
    return 'skipped';
  const r = await requestJson('/api/push/sync', {
    method: 'POST',
    body: { endpoint: record.pushEndpoint, prefs, state },
  });
  if (r.status === 404 && r.body?.error === 'unknown-subscription') return 'resubscribe';
  if (!r.ok) return 'failed';
  await writeNotify((prev) => ({ ...prev, syncHash: hash, syncAt: Date.now() }));
  return 'ok';
}

/** Drop the subscription locally and on the server. Never throws. */
export async function removePushSubscription(): Promise<void> {
  const record = await readNotify();
  let endpoint = record.pushEndpoint;
  try {
    const reg = await registration();
    const sub = await reg?.pushManager?.getSubscription();
    if (sub) {
      endpoint = endpoint ?? sub.endpoint;
      await sub.unsubscribe().catch(() => false);
    }
  } catch {
    /* nothing to drop */
  }
  if (endpoint) await requestJson('/api/push/unsubscribe', { method: 'POST', body: { endpoint } });
  await writeNotify(({ pushEndpoint: _e, pushKey: _k, syncHash: _h, syncAt: _a, ...rest }) => rest);
}

/** Ask the server to send a real test push. */
export async function requestServerTest(): Promise<boolean> {
  const record = await readNotify();
  if (!record.pushEndpoint) return false;
  // Shown as a system notification even while Selah is focused.
  await writeNotify((prev) => ({ ...prev, forceUntil: Date.now() + 60_000 }));
  const r = await requestJson('/api/push/test', {
    method: 'POST',
    body: { endpoint: record.pushEndpoint },
  });
  return r.ok;
}
