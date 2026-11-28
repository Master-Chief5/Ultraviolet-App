/**
 * Scroll-direction logic for the reader's top bar: it slips away while reading down the page
 * and returns as soon as the reader scrolls back up. Pure, so it can be unit-tested and fed
 * from a scroll listener.
 */
export interface BarState {
  hidden: boolean;
  /** Last scroll position seen */
  lastY: number;
  /** Where the current run in one direction started */
  anchorY: number;
  /** +1 scrolling down, -1 scrolling up, 0 unknown */
  direction: -1 | 0 | 1;
}

export interface BarOptions {
  /** The bar never hides above this scroll position */
  topZone?: number;
  /** Distance scrolled down in one run before the bar hides */
  hideAfter?: number;
  /** Distance scrolled up in one run before the bar returns */
  showAfter?: number;
}

export const initialBarState = (y = 0): BarState => ({ hidden: false, lastY: y, anchorY: y, direction: 0 });

/** Fold the next scroll position into the bar state. Returns the same object when nothing changed. */
export function nextBarState(state: BarState, y: number, opts: BarOptions = {}): BarState {
  const topZone = opts.topZone ?? 96;
  const hideAfter = opts.hideAfter ?? 28;
  const showAfter = opts.showAfter ?? 10;
  const pos = Math.max(0, y); // ignore rubber-band overscroll
  if (pos === state.lastY) return state;
  const direction: 1 | -1 = pos > state.lastY ? 1 : -1;
  const anchorY = direction === state.direction ? state.anchorY : state.lastY;
  let hidden = state.hidden;
  if (pos <= topZone) hidden = false;
  else if (direction === 1 && pos - anchorY >= hideAfter) hidden = true;
  else if (direction === -1 && anchorY - pos >= showAfter) hidden = false;
  return { hidden, lastY: pos, anchorY, direction };
}
