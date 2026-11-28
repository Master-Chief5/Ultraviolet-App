/** Push delivery behind an interface so handlers can be tested with a fake sender. */
import { PUSH_TIMEOUT_MS, PUSH_TOPIC, PUSH_TTL_SECONDS } from './constants.js';
import type { PushPayload, PushSubscriptionJSON } from './types.js';

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export type SendOutcome =
  | { ok: true }
  /** The push service says the subscription no longer exists (404/410): delete it. */
  | { ok: false; gone: true; status: number }
  | { ok: false; gone: false; status: number | null; message: string };

export interface PushSender {
  send(subscription: PushSubscriptionJSON, payload: PushPayload): Promise<SendOutcome>;
}

/** Classify anything thrown by web-push (WebPushError has statusCode; network errors do not). */
export function classifySendError(err: unknown): SendOutcome {
  const status =
    typeof err === 'object' && err !== null && typeof (err as { statusCode?: unknown }).statusCode === 'number'
      ? (err as { statusCode: number }).statusCode
      : null;
  if (status === 404 || status === 410) return { ok: false, gone: true, status };
  const message = err instanceof Error ? err.message : 'send failed';
  return { ok: false, gone: false, status, message: message.slice(0, 200) };
}

/** web-push v4 (ESM, named exports). VAPID details are passed per call; no global state. */
export function webPushSender(vapid: VapidConfig): PushSender {
  return {
    async send(subscription, payload) {
      const { sendNotification } = await import('web-push');
      try {
        await sendNotification(subscription, JSON.stringify(payload), {
          vapidDetails: vapid,
          TTL: PUSH_TTL_SECONDS,
          urgency: 'normal',
          topic: PUSH_TOPIC,
          timeout: PUSH_TIMEOUT_MS,
        });
        return { ok: true };
      } catch (err) {
        return classifySendError(err);
      }
    },
  };
}
