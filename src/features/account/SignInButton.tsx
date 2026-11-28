/**
 * The sign-in control. On the web: Google's own button (Identity Services is loaded only when this
 * mounts). In the Android app: a button that continues in the system browser.
 */
import { useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { isNative } from '@/native/platform';
import { Button } from '@/ui';
import { renderGoogleButton } from '@/sync/google';
import { startAppSignIn, useAccount } from '@/sync';
import './account.css';

export interface SignInButtonProps {
  /** Receives Google's ID token (web) */
  onCredential: (credential: string) => void;
  /** Overrides the client id known to the account store (the /auth/app page) */
  clientId?: string | null;
  busy?: boolean;
}

export function SignInButton({ onCredential, clientId, busy }: SignInButtonProps) {
  const known = useAccount((s) => s.cloud.clientId);
  const id = clientId ?? known;
  const native = isNative();
  const holder = useRef<HTMLDivElement>(null);
  const callback = useRef(onCredential);
  callback.current = onCredential;
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (native || !id || !holder.current) return;
    let alive = true;
    setState('loading');
    renderGoogleButton(holder.current, id, (c) => callback.current(c)).then(
      () => alive && setState('ready'),
      () => alive && setState('failed'),
    );
    return () => {
      alive = false;
    };
  }, [native, id, attempt]);

  if (native) {
    return (
      <div className="account-signin">
        <Button
          variant="primary"
          loading={opening || busy}
          icon={<ExternalLink size={16} strokeWidth={1.8} aria-hidden />}
          onClick={() => {
            setError(null);
            setOpening(true);
            startAppSignIn()
              .catch((err: unknown) => setError(err instanceof Error ? err.message : 'The browser could not be opened.'))
              .finally(() => setOpening(false));
          }}
          data-signin-native
        >
          Sign in with Google
        </Button>
        <p className="ui-caption faint">Opens your browser. You come back to Selah when you are done.</p>
        {error && (
          <p className="account-error" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="account-signin" aria-busy={busy || state === 'loading' || undefined}>
      <div ref={holder} className="account-gis" data-signin-google hidden={state === 'failed'} />
      {state === 'loading' && <p className="ui-caption faint">Loading Google sign-in…</p>}
      {state === 'failed' && (
        <p className="account-error" role="alert">
          Google sign-in could not load{typeof navigator !== 'undefined' && navigator.onLine === false ? ' while you are offline' : ''}.{' '}
          <button type="button" className="account-link" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </p>
      )}
      {busy && <p className="ui-caption faint">Signing in…</p>}
    </div>
  );
}
