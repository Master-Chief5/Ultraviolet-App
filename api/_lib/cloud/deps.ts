/** Production wiring for api/cloud/*: config, Vercel Blob storage and Google's JWKS, created once per instance. */
import { memoryRateLimiter } from '../ratelimit.js';
import { readCloudConfig } from './config.js';
import type { CloudDeps } from './handlers.js';
import { BlobCloudStore } from './store.js';
import { googleVerifier } from './tokens.js';

let cached: CloudDeps | undefined;

export function getCloudDeps(): CloudDeps {
  cached ??= {
    config: readCloudConfig(process.env),
    store: new BlobCloudStore(),
    google: googleVerifier(),
    now: () => new Date(),
    limiter: memoryRateLimiter(120, 10 * 60_000),
    // Never log tokens, credentials, emails or documents.
    log: (event, data) => console.log(JSON.stringify({ svc: 'selah-sync', event, ...data })),
  };
  return cached;
}
