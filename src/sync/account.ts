/**
 * The signed-in account on this device (persisted under selah:account, like the other stores) and
 * the transient sync status. Also where the app learns the site's address (selah.cloud.json, or
 * the address typed into Settings when the Android app was built without one).
 */
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { appStorage, STORAGE_KEYS } from '@/store/storage';
import { isNative } from '@/native/platform';
import cloudFile from '../../selah.cloud.json';

export interface CloudUser {
  sub: string;
  email: string;
  name: string;
  picture: string;
}

export type SyncStatus = 'off' | 'signed-out' | 'idle' | 'syncing' | 'offline' | 'error';

export interface PendingAppSignIn {
  verifier: string;
  state: string;
  createdAt: string;
}

export interface AccountData {
  user: CloudUser | null;
  token: string | null;
  tokenExpiresAt: string | null;
  /** Version of the cloud copy this device last saw */
  version: number;
  lastSyncedAt: string | null;
  /** False until the first sync after signing in on this device */
  firstSyncDone: boolean;
  /** Last known answer of /api/cloud/config (so the UI is right offline) */
  cloud: { enabled: boolean; clientId: string | null };
  /** Site address typed into Settings (native app built without one) */
  siteOrigin: string;
  /** Android: a sign-in in progress in the system browser */
  pending: PendingAppSignIn | null;
}

export interface AccountState extends AccountData {
  status: SyncStatus;
  /** Short human note (e.g. "Please sign in again"), shown under the status */
  note: string | null;
  patch: (p: Partial<AccountData & { status: SyncStatus; note: string | null }>) => void;
  /** Forget the session (keeps the data on this device). */
  signOutLocal: (note?: string | null) => void;
}

const initial = (): AccountData => ({
  user: null,
  token: null,
  tokenExpiresAt: null,
  version: 0,
  lastSyncedAt: null,
  firstSyncDone: false,
  cloud: { enabled: false, clientId: null },
  siteOrigin: '',
  pending: null,
});

export const useAccount = create<AccountState>()(
  persist(
    (set) => ({
      ...initial(),
      status: 'off',
      note: null,
      patch: (p) => set(p),
      signOutLocal: (note = null) =>
        set((s) => ({
          user: null,
          token: null,
          tokenExpiresAt: null,
          version: 0,
          lastSyncedAt: null,
          firstSyncDone: false,
          pending: null,
          note,
          status: s.cloud.enabled ? 'signed-out' : 'off',
        })),
    }),
    {
      name: STORAGE_KEYS.account,
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: ({ user, token, tokenExpiresAt, version, lastSyncedAt, firstSyncDone, cloud, siteOrigin, pending }) => ({
        user,
        token,
        tokenExpiresAt,
        version,
        lastSyncedAt,
        firstSyncDone,
        cloud,
        siteOrigin,
        pending,
      }),
    },
  ),
);

const FILE_ORIGIN = typeof cloudFile.siteOrigin === 'string' ? cloudFile.siteOrigin.trim() : '';

/** A site address the user typed: https only, origin part only; null when invalid. */
export function parseSiteOrigin(input: string): string | null {
  const v = input.trim();
  if (!v) return null;
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(v) ? v : `https://${v}`);
    if (u.protocol !== 'https:' || !u.hostname.includes('.')) return null;
    return u.origin;
  } catch {
    return null;
  }
}

/** The configured public address of the Selah site ('' when unknown). */
export function siteOrigin(): string {
  return parseSiteOrigin(FILE_ORIGIN) ?? useAccount.getState().siteOrigin;
}

/** True when selah.cloud.json names the site (the address field is then not needed). */
export const siteOriginFromFile = (): boolean => parseSiteOrigin(FILE_ORIGIN) !== null;

/** Base URL for /api/cloud/*: relative on the web, the site's address inside the app ('' = unknown). */
export function apiBase(): string | null {
  if (!isNative()) return '';
  const o = siteOrigin();
  return o || null;
}
