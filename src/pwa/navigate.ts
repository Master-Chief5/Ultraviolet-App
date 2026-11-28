/**
 * Navigate from outside React (service-worker messages, toasts raised by background code).
 * Pushes a history entry shaped like react-router's own and fires popstate so BrowserRouter picks
 * it up without a reload; falls back to a full navigation if anything goes wrong.
 */
export function navigateTo(url: string): void {
  if (typeof window === 'undefined') return;
  let target: URL;
  try {
    target = new URL(url, window.location.origin);
  } catch {
    return;
  }
  if (target.origin !== window.location.origin) return;
  const path = target.pathname + target.search + target.hash;
  const here = window.location.pathname + window.location.search + window.location.hash;
  if (path === here) return;
  try {
    const prev = (window.history.state ?? {}) as { idx?: number };
    const idx = typeof prev.idx === 'number' ? prev.idx + 1 : 0;
    window.history.pushState({ usr: null, key: Math.random().toString(36).slice(2, 10), idx }, '', path);
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  } catch {
    window.location.assign(path);
  }
}
