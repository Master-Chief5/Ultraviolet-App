/**
 * App chrome state shared between the shell and pages: whether the floating tab bar is hidden
 * (immersive screens) and how much the backdrop is dimmed behind the current page.
 */
import { useEffect } from 'react';
import { create } from 'zustand';

export interface ChromeOptions {
  /** Hide the tab bar (reader, composer, onboarding) */
  immersive?: boolean;
  /** 0..1 — darken the backdrop behind the page for reading comfort */
  dim?: number;
}

interface ChromeState {
  immersive: boolean;
  dim: number;
  set: (patch: Partial<Pick<ChromeState, 'immersive' | 'dim'>>) => void;
}

export const DEFAULT_DIM = 0.12;

export const useChromeStore = create<ChromeState>((set) => ({
  immersive: false,
  dim: DEFAULT_DIM,
  set: (patch) => set(patch),
}));

/** Declare this page's chrome needs for as long as it is mounted. */
export function useChrome({ immersive = false, dim = DEFAULT_DIM }: ChromeOptions = {}): void {
  useEffect(() => {
    useChromeStore.getState().set({ immersive, dim });
    return () => useChromeStore.getState().set({ immersive: false, dim: DEFAULT_DIM });
  }, [immersive, dim]);
}
