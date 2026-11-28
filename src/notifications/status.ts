/** What the reminder layers are actually doing on this device — read by Settings for an honest status. */
import { create } from 'zustand';
import type { PermissionState_ } from './logic';

export type LayerState = 'off' | 'active' | 'unavailable' | 'denied' | 'pending' | 'error';

export interface ReminderStatus {
  permission: PermissionState_;
  /** Layer 1: a timer in the open page is armed */
  local: LayerState;
  /** Epoch ms the local timer next looks again (the reminder time, the evening nudge or midnight) */
  nextAt?: number;
  /** Layer 2: Periodic Background Sync registered */
  periodic: LayerState;
  /** Layer 3: server Web Push subscription known to the reminder service */
  push: LayerState;
  /** Android app: reminders scheduled ahead as local notifications */
  native?: LayerState;
  /** The reminder service answered /api/push/config with enabled: true */
  serverReady: boolean;
  /** Last reminder shown by any layer on this device (epoch ms) */
  lastShownAt?: number;
  /** Human-readable last problem, if any */
  lastError?: string;
}

export const useReminderStatus = create<ReminderStatus>()(() => ({
  permission: 'unsupported',
  local: 'off',
  periodic: 'off',
  push: 'off',
  serverReady: false,
}));

export function setStatus(patch: Partial<ReminderStatus>): void {
  useReminderStatus.setState(patch);
}

/** Reminders reach this device even when Selah is fully closed. */
export function arrivesWhenClosed(
  s: Pick<ReminderStatus, 'push' | 'periodic'> & Partial<Pick<ReminderStatus, 'native'>>,
): boolean {
  return s.native === 'active' || s.push === 'active' || s.periodic === 'active';
}
