/**
 * The sync run: pull → merge(local, remote) → apply locally if anything changed → push if the
 * merged document differs from the cloud copy → on 409 merge with the newer copy and retry.
 * Runs are serialised. Written against injected dependencies so it is tested with a fake API.
 */
import { CloudError, type CloudApi } from './api';
import type { AccountData, SyncStatus } from './account';
import { arrivedFrom, coerceDoc, compactDoc, hasData, mergeDocs, normalizeDoc, sameDoc, type Arrived, type SyncDoc } from './doc';

export const REFRESH_BEFORE_MS = 30 * 86_400_000;
const MAX_ATTEMPTS = 3;

export interface EngineDeps {
  api: Pick<CloudApi, 'get' | 'put' | 'refresh'>;
  account: () => Pick<AccountData, 'token' | 'tokenExpiresAt' | 'firstSyncDone'>;
  patch: (p: Partial<AccountData> & { status?: SyncStatus; note?: string | null }) => void;
  signOut: (note: string) => void;
  local: () => SyncDoc;
  apply: (doc: SyncDoc, local: SyncDoc) => void;
  now: () => Date;
  online: () => boolean;
}

export interface SyncOutcome {
  ok: boolean;
  status: SyncStatus;
  /** First successful sync since signing in on this device */
  first?: boolean;
  /** The cloud held data before this run */
  cloudHadData?: boolean;
  /** What arrived from the cloud in this run */
  arrived?: Arrived;
}

const add = (a: Arrived, b: Arrived): Arrived => ({ entries: a.entries + b.entries, saved: a.saved + b.saved, chapters: a.chapters + b.chapters });

export function createSyncEngine(deps: EngineDeps) {
  async function run(): Promise<SyncOutcome> {
    const acc = deps.account();
    if (!acc.token) return { ok: false, status: 'signed-out' };
    if (!deps.online()) {
      deps.patch({ status: 'offline' });
      return { ok: false, status: 'offline' };
    }
    deps.patch({ status: 'syncing' });
    try {
      let token = acc.token;
      const exp = acc.tokenExpiresAt ? Date.parse(acc.tokenExpiresAt) : 0;
      if (exp - deps.now().getTime() < REFRESH_BEFORE_MS) {
        const s = await deps.api.refresh(token);
        token = s.token;
        deps.patch({ token: s.token, tokenExpiresAt: s.expiresAt, user: s.user });
      }

      let remote = await deps.api.get(token);
      let arrived: Arrived = { entries: 0, saved: 0, chapters: 0 };
      let cloudHadData: boolean | undefined;
      let version = remote.version;
      for (let attempt = 1; ; attempt++) {
        const remoteDoc = remote.doc == null ? null : coerceDoc(remote.doc);
        if (remote.doc != null && !remoteDoc) throw new CloudError(-1, 'newer-schema');
        cloudHadData ??= remoteDoc ? hasData(remoteDoc) : false;
        const local = deps.local();
        const merged = compactDoc(remoteDoc ? mergeDocs(local, remoteDoc) : normalizeDoc(local), deps.now());
        if (!sameDoc(merged, local)) {
          arrived = add(arrived, arrivedFrom(local, merged));
          deps.apply(merged, local);
        }
        if (remoteDoc && sameDoc(merged, remoteDoc)) {
          version = remote.version;
          break;
        }
        try {
          version = (await deps.api.put(token, remote.version, merged)).version;
          break;
        } catch (err) {
          if (err instanceof CloudError && err.status === 409 && attempt < MAX_ATTEMPTS) {
            remote = { version: Number(err.body?.version ?? 0), doc: err.body?.doc ?? null };
            continue;
          }
          throw err;
        }
      }
      deps.patch({ version, lastSyncedAt: deps.now().toISOString(), firstSyncDone: true, status: 'idle', note: null });
      return { ok: true, status: 'idle', first: !acc.firstSyncDone, cloudHadData, arrived };
    } catch (err) {
      const e = err instanceof CloudError ? err : new CloudError(-1, 'unexpected');
      if (e.status === 401) {
        deps.signOut('Your sign-in has expired. Please sign in again — everything on this device is still here.');
        return { ok: false, status: 'signed-out' };
      }
      if (e.status === 0) {
        deps.patch({ status: 'offline', note: null });
        return { ok: false, status: 'offline' };
      }
      deps.patch({ status: 'error', note: errorNote(e) });
      return { ok: false, status: 'error' };
    }
  }

  let current: Promise<SyncOutcome> | null = null;
  let queued: Promise<SyncOutcome> | null = null;

  /** Start a run, or (when one is running) queue exactly one more after it. */
  function sync(): Promise<SyncOutcome> {
    if (!current) {
      current = run().finally(() => {
        current = null;
      });
      return current;
    }
    queued ??= current.then(() => {
      queued = null;
      return sync();
    });
    return queued;
  }

  return { sync, running: () => current !== null };
}

export function errorNote(e: CloudError): string {
  switch (e.code) {
    case 'newer-schema':
      return 'Your cloud copy was saved by a newer version of Selah. Update Selah on this device to keep syncing.';
    case 'account-not-allowed':
      return 'This Google account is not allowed to sync with this Selah site.';
    case 'too-many-accounts':
      return 'This Selah site has reached its limit of accounts.';
    case 'body-too-large':
      return 'Your data has grown too large to sync.';
    case 'sync-not-configured':
      return 'Sync is not set up on the server yet.';
    case 'rate-limited':
      return 'Too many requests just now. Selah will try again shortly.';
    default:
      return 'Sync did not go through. Selah will try again.';
  }
}
