/** Account & sync: Google sign-in and the cloud copy on the Selah site. */
import { useEffect, useState } from 'react';
import { CloudOff, LogOut, RefreshCw, Trash2 } from 'lucide-react';
import { isNative } from '@/native/platform';
import { Button, Sheet, toast } from '@/ui';
import { SignInButton } from '@/features/account/SignInButton';
import {
  checkConfig,
  deleteCloudCopy,
  parseSiteOrigin,
  signInWithCredential,
  signOut,
  siteOrigin,
  siteOriginFromFile,
  syncNow,
  useAccount,
  type SyncStatus,
} from '@/sync';
import { Section } from './parts';
import '@/features/account/account.css';

export function syncedAgo(iso: string | null, now = Date.now()): string {
  if (!iso) return 'Not synced yet';
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 45) return 'Synced just now';
  const m = Math.round(s / 60);
  if (m < 60) return `Synced ${m} ${m === 1 ? 'minute' : 'minutes'} ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `Synced ${h} ${h === 1 ? 'hour' : 'hours'} ago`;
  return `Synced ${new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
}

function statusLine(status: SyncStatus, last: string | null, now: number): string {
  if (status === 'syncing') return 'Syncing…';
  if (status === 'offline') return 'Offline — will sync when you are back online';
  return syncedAgo(last, now);
}

/** Android app built without a site address: let the user type it once. */
function SiteField() {
  const [value, setValue] = useState(siteOrigin());
  const [error, setError] = useState<string | null>(null);
  const save = () => {
    const origin = parseSiteOrigin(value);
    if (!origin) return setError('Enter the https address of your Selah site.');
    setError(null);
    setValue(origin);
    useAccount.getState().patch({ siteOrigin: origin });
    void checkConfig(true).then(() => {
      if (!useAccount.getState().cloud.enabled) toast('That site does not offer sync yet.');
    });
  };
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <label className="settings-block__label" htmlFor="settings-site">
        Your Selah site address
      </label>
      <div className="account-site">
        <input
          id="settings-site"
          className="field"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="https://your-selah.vercel.app"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <Button type="submit" variant="outline" size="sm">
          Save
        </Button>
      </div>
      {error && <p className="account-error">{error}</p>}
    </form>
  );
}

export function SyncSection() {
  const status = useAccount((s) => s.status);
  const user = useAccount((s) => s.user);
  const token = useAccount((s) => s.token);
  const last = useAccount((s) => s.lastSyncedAt);
  const note = useAccount((s) => s.note);
  const [busy, setBusy] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [now, setNow] = useState(Date.now);
  const askSite = isNative() && !siteOriginFromFile() && !token;

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => setNow(Date.now()), [last, status]);

  const onCredential = (credential: string) => {
    setBusy(true);
    setSignInError(null);
    signInWithCredential(credential)
      .catch((err: unknown) => setSignInError(err instanceof Error ? err.message : 'Sign-in did not work.'))
      .finally(() => setBusy(false));
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await deleteCloudCopy();
      setConfirmDelete(false);
      toast.success('Your cloud copy is deleted. This device is signed out and keeps its data.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'The cloud copy could not be deleted.');
    } finally {
      setDeleting(false);
    }
  };

  let body;
  if (status === 'off' && !token) {
    body = (
      <div className="account-block">
        <p className="ui-caption faint">Sync is not set up yet.</p>
        {askSite && <SiteField />}
      </div>
    );
  } else if (!token || !user) {
    body = (
      <div className="account-block">
        <p className="muted">
          Sign in with Google to keep your reading, reflections and saved verses on every device where you sign in. Everything still lives on
          this device and works offline.
        </p>
        {note && <p className="account-status">{note}</p>}
        <SignInButton onCredential={onCredential} busy={busy} />
        {signInError && (
          <p className="account-error" role="alert">
            {signInError}
          </p>
        )}
        {askSite && <SiteField />}
      </div>
    );
  } else {
    body = (
      <div className="account-block" data-account="signed-in">
        <div className="account-user">
          {user.picture ? (
            <img className="account-avatar" src={user.picture} alt="" referrerPolicy="no-referrer" />
          ) : (
            <span className="account-avatar" aria-hidden>
              {(user.name || user.email).slice(0, 1).toUpperCase()}
            </span>
          )}
          <span className="account-user__text">
            <span className="account-user__name">{user.name || 'Signed in'}</span>
            <span className="account-user__email">{user.email}</span>
          </span>
        </div>
        <p className="account-status" data-status={status} role="status" data-sync-status>
          {status === 'error' ? (note ?? 'Sync did not go through.') : statusLine(status, last, now)}
        </p>
        <div className="account-actions">
          <Button size="sm" variant="outline" icon={<RefreshCw size={15} strokeWidth={1.8} aria-hidden />} loading={status === 'syncing'} onClick={() => void syncNow()}>
            {status === 'error' ? 'Retry' : 'Sync now'}
          </Button>
          <Button size="sm" variant="ghost" icon={<LogOut size={15} strokeWidth={1.8} aria-hidden />} onClick={() => signOut()}>
            Sign out
          </Button>
          <Button size="sm" variant="ghost" className="account-danger" icon={<Trash2 size={15} strokeWidth={1.8} aria-hidden />} onClick={() => setConfirmDelete(true)}>
            Delete cloud copy
          </Button>
        </div>
        <p className="ui-caption faint">Signing out keeps everything on this device.</p>
      </div>
    );
  }

  return (
    <Section id="sync" title="Account & sync">
      {body}
      <Sheet
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete your cloud copy?"
        footer={
          <div className="row settings-sheet-actions">
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Keep it
            </Button>
            <Button variant="danger" loading={deleting} icon={<CloudOff size={16} strokeWidth={1.8} aria-hidden />} onClick={() => void remove()}>
              Delete
            </Button>
          </div>
        }
      >
        <div className="stack settings-sheet">
          <p>
            The copy of your data stored with your Google account on the Selah site will be deleted, and this device will be signed out. Your data
            on this device stays as it is.
          </p>
          <p className="muted">Another device that is still signed in will upload its own data again the next time it syncs.</p>
        </div>
      </Sheet>
    </Section>
  );
}
