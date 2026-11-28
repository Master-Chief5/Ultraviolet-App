import { describe, expect, it } from 'vitest';
import { initialBarState, nextBarState, type BarState } from './scroll';

function run(positions: number[], start = initialBarState()): BarState {
  return positions.reduce((s, y) => nextBarState(s, y), start);
}

describe('nextBarState', () => {
  it('starts visible', () => {
    expect(initialBarState().hidden).toBe(false);
  });

  it('stays visible near the top however fast the page moves', () => {
    expect(run([10, 40, 80, 96]).hidden).toBe(false);
  });

  it('hides after scrolling down far enough past the top zone', () => {
    expect(run([60, 120, 180]).hidden).toBe(true);
  });

  it('ignores small jitters downward', () => {
    const s = run([200, 190]); // now heading up at 190, visible
    expect(s.hidden).toBe(false);
    expect(run([195, 200, 205], s).hidden).toBe(false); // +15 from the turn, below the threshold
    expect(run([195, 205, 225], s).hidden).toBe(true); // +35
  });

  it('returns as soon as the reader scrolls up a little', () => {
    const down = run([100, 300, 600]);
    expect(down.hidden).toBe(true);
    expect(nextBarState(down, 596).hidden).toBe(true); // 4px: not yet
    expect(run([596, 588], down).hidden).toBe(false); // 12px up
  });

  it('shows again when the page returns to the top zone in one jump', () => {
    const down = run([100, 300, 600]);
    expect(nextBarState(down, 0).hidden).toBe(false);
  });

  it('hides on a programmatic jump far down the page', () => {
    expect(nextBarState(initialBarState(0), 2400).hidden).toBe(true);
  });

  it('treats overscroll (negative positions) as the top', () => {
    const s = nextBarState(initialBarState(0), -40);
    expect(s.lastY).toBe(0);
    expect(s.hidden).toBe(false);
  });

  it('returns the same object when the position did not change', () => {
    const s = run([100, 300]);
    expect(nextBarState(s, 300)).toBe(s);
  });

  it('respects custom thresholds', () => {
    const s = [50, 100, 150].reduce((acc, y) => nextBarState(acc, y, { topZone: 0, hideAfter: 200 }), initialBarState());
    expect(s.hidden).toBe(false);
    expect(nextBarState(s, 260, { topZone: 0, hideAfter: 200 }).hidden).toBe(true);
  });
});
