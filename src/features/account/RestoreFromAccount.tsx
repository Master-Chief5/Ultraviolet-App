/** Welcome, first card: "Sign in to restore" — shown only when sync is set up on this site. */
import { useEffect, useRef, useState } from 'react';
import { CloudDownload } from 'lucide-react';
import { Sheet, toast } from '@/ui';
import { arrivedLine, onFirstSync, signInWithCredential, useAccount } from '@/sync';
import { SignInButton } from './SignInButton';
import './account.css';

export function RestoreFromAccount({ onRestored }: { onRestored: (message: string) => void }) {
  const enabled = useAccount((s) => s.cloud.enabled);
  const signedIn = useAccount((s) => Boolean(s.token));
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const restored = useRef(onRestored);
  restored.current = onRestored;

  // The first sync after signing in (web popup or the Android deep link) ends here.
  useEffect(
    () =>
      onFirstSync((out) => {
        setOpen(false);
        if (out.cloudHadData) {
          const line = arrivedLine(out);
          restored.current(line ? `Welcome back · ${line}` : 'Welcome back. Your account is synced.');
        } else {
          toast.success('Signed in. Your reading will sync from here on.');
        }
        return true;
      }),
    [],
  );

  if (!enabled || signedIn) return null;

  return (
    <>
      <button type="button" className="welcome-link" onClick={() => setOpen(true)} data-welcome-signin>
        <CloudDownload size={15} strokeWidth={1.7} aria-hidden />
        Sign in to restore
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Sign in to restore">
        <div className="stack account-block">
          <p className="muted">If you use Selah on another device, sign in with the same Google account to bring your reading, reflections and saved verses here.</p>
          {open && (
            <SignInButton
              busy={busy}
              onCredential={(credential) => {
                setBusy(true);
                setError(null);
                signInWithCredential(credential)
                  .then((out) => {
                    if (!out.ok) setError('You are signed in, but the first sync did not go through. Selah will keep trying.');
                  })
                  .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Sign-in did not work.'))
                  .finally(() => setBusy(false));
              }}
            />
          )}
          {error && (
            <p className="account-error" role="alert">
              {error}
            </p>
          )}
        </div>
      </Sheet>
    </>
  );
}
