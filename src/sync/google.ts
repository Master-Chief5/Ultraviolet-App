/** Google Identity Services: loaded only when a sign-in button is about to be shown. */

interface GsiButtonOptions {
  type?: 'standard' | 'icon';
  theme?: 'outline' | 'filled_blue' | 'filled_black';
  size?: 'large' | 'medium' | 'small';
  text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
  shape?: 'rectangular' | 'pill' | 'circle' | 'square';
  logo_alignment?: 'left' | 'center';
  width?: number;
}

interface GsiId {
  initialize(o: { client_id: string; callback: (r: { credential?: string }) => void; ux_mode?: 'popup'; auto_select?: boolean; use_fedcm_for_button?: boolean }): void;
  renderButton(el: HTMLElement, o: GsiButtonOptions): void;
  disableAutoSelect(): void;
}

declare global {
  interface Window {
    google?: { accounts?: { id?: GsiId } };
  }
}

const SRC = 'https://accounts.google.com/gsi/client';
let loading: Promise<GsiId> | null = null;

export function loadGis(timeoutMs = 15_000): Promise<GsiId> {
  const ready = window.google?.accounts?.id;
  if (ready) return Promise.resolve(ready);
  loading ??= new Promise<GsiId>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SRC;
    script.async = true;
    script.defer = true;
    const timer = window.setTimeout(() => fail(), timeoutMs);
    function fail() {
      window.clearTimeout(timer);
      script.remove();
      loading = null;
      reject(new Error('gis-unavailable'));
    }
    script.onload = () => {
      window.clearTimeout(timer);
      const id = window.google?.accounts?.id;
      if (id) resolve(id);
      else fail();
    };
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return loading;
}

/** Render Google's own button into `el`; `onCredential` receives the ID token. */
export async function renderGoogleButton(el: HTMLElement, clientId: string, onCredential: (credential: string) => void): Promise<void> {
  const id = await loadGis();
  id.initialize({
    client_id: clientId,
    ux_mode: 'popup',
    auto_select: false,
    callback: (r) => {
      if (r.credential) onCredential(r.credential);
    },
  });
  el.replaceChildren();
  id.renderButton(el, { type: 'standard', theme: 'filled_black', size: 'large', text: 'signin_with', shape: 'pill', logo_alignment: 'left', width: Math.min(320, Math.max(200, el.clientWidth || 280)) });
}

export function forgetGoogleSelection(): void {
  try {
    window.google?.accounts?.id?.disableAutoSelect();
  } catch {
    /* not loaded */
  }
}
