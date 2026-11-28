/**
 * /auth/app — opened in the system browser by the Android app (Google does not allow sign-in
 * inside an app's WebView). Signs in with Google, gets a one-time code bound to the app's
 * challenge and hands it back through selah://auth. Works in a browser that never opened Selah.
 */
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Glass } from '@/ui';
import { useChrome } from '@/app/chrome';
import { checkConfig, codeForApp, useAccount } from '@/sync';
import { SignInButton } from './SignInButton';
import './account.css';

const PARAM = /^[A-Za-z0-9_-]{16,128}$/;

export default function AppAuthPage() {
  useChrome({ immersive: true, dim: 0.35 });
  const [params] = useSearchParams();
  const challenge = params.get('challenge') ?? '';
  const state = params.get('state') ?? '';
  const valid = PARAM.test(challenge) && PARAM.test(state);
  const enabled = useAccount((s) => s.cloud.enabled);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Sign in · Selah';
    void checkConfig().finally(() => setChecked(true));
  }, []);

  const onCredential = useMemo(
    () => (credential: string) => {
      setBusy(true);
      setError(null);
      codeForApp(credential, { challenge, state })
        .then((code) => {
          const url = `selah://auth?${new URLSearchParams({ code, state })}`;
          setLink(url);
          // Chrome may ignore a scripted jump to an app without a tap; the button below always works.
          window.location.href = url;
        })
        .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Sign-in did not work.'))
        .finally(() => setBusy(false));
    },
    [challenge, state],
  );

  let content;
  if (!valid) {
    content = <p className="muted">This page finishes signing in for the Selah app. Start from Settings → Account &amp; sync in the app.</p>;
  } else if (link) {
    content = (
      <>
        <p className="muted">You are signed in. Return to the app to finish.</p>
        <a className="ui-btn ui-btn--primary ui-btn--lg" href={link} data-return-to-app>
          Return to Selah
        </a>
      </>
    );
  } else if (!checked) {
    content = <p className="ui-caption faint">One moment…</p>;
  } else if (!enabled) {
    content = <p className="muted">Sync is not set up on this site yet.</p>;
  } else {
    content = (
      <>
        <p className="muted">Sign in with your Google account to connect the Selah app on your phone.</p>
        <SignInButton onCredential={onCredential} busy={busy} />
        {error && (
          <p className="account-error" role="alert">
            {error}
          </p>
        )}
      </>
    );
  }

  return (
    <main className="auth-app" data-screen="auth-app">
      <Glass className="auth-app__card" tone="strong">
        <span className="auth-app__word">Selah</span>
        <span className="eyebrow">Sign in for the app</span>
        {content}
      </Glass>
    </main>
  );
}
