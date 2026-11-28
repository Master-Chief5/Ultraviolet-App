/** Reads the service configuration from environment variables. Never exposes secret values. */
import type { BlobAccess } from './store.js';
import type { VapidConfig } from './sender.js';

export type Env = Record<string, string | undefined>;

export interface ServiceConfig {
  /** Present only when all three VAPID variables are set and plausible. */
  vapid: VapidConfig | null;
  /** True when Vercel Blob credentials are available. */
  storage: boolean;
  blobAccess: BlobAccess;
  cronSecret: string | null;
  /** Running on Vercel (any environment) rather than locally / in tests. */
  deployed: boolean;
}

const B64URL = /^[A-Za-z0-9_-]+=*$/;

function readVapid(env: Env): VapidConfig | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  const subject = env.VAPID_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject) return null;
  // P-256: public key is 65 bytes (87 base64url chars), private key 32 bytes (43 chars).
  if (!B64URL.test(publicKey) || !B64URL.test(privateKey)) return null;
  if (publicKey.replace(/=+$/, '').length !== 87 || privateKey.replace(/=+$/, '').length !== 43) return null;
  if (!/^(mailto:\S+@\S+|https:\/\/\S+)$/.test(subject)) return null;
  return { publicKey, privateKey, subject };
}

export function readConfig(env: Env = process.env): ServiceConfig {
  return {
    vapid: readVapid(env),
    storage: Boolean(env.BLOB_READ_WRITE_TOKEN?.trim() || env.BLOB_STORE_ID?.trim()),
    blobAccess: env.PUSH_BLOB_ACCESS === 'public' ? 'public' : 'private',
    cronSecret: env.CRON_SECRET?.trim() || null,
    deployed: env.VERCEL === '1' || Boolean(env.VERCEL_ENV),
  };
}

export const isEnabled = (c: ServiceConfig): boolean => c.vapid !== null && c.storage;
