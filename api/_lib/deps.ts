/** Production wiring: real config, Vercel Blob storage and web-push, created once per instance. */
import { readConfig } from './config.js';
import type { Deps } from './handlers.js';
import { memoryRateLimiter } from './ratelimit.js';
import { webPushSender, type PushSender } from './sender.js';
import { BlobStore } from './store.js';

let cached: Deps | undefined;

const disabledSender: PushSender = {
  async send() {
    return { ok: false, gone: false, status: null, message: 'push not configured' };
  },
};

export function getDeps(): Deps {
  if (cached) return cached;
  const config = readConfig(process.env);
  cached = {
    config,
    store: new BlobStore(config.blobAccess),
    sender: config.vapid ? webPushSender(config.vapid) : disabledSender,
    now: () => new Date(),
    limiter: memoryRateLimiter(30, 10 * 60_000),
    testLimiter: memoryRateLimiter(6, 10 * 60_000),
    log: (event, data) => console.log(JSON.stringify({ svc: 'selah-push', event, ...data })),
  };
  return cached;
}
