/**
 * Subscription storage behind a tiny interface, with an in-memory implementation (tests, local dev)
 * and a Vercel Blob implementation (one JSON document per subscription at push/subs/<id>.json).
 */
import { createHash } from 'node:crypto';
import { SUBS_PREFIX } from './constants.js';
import type { SubscriptionRecord } from './types.js';

export interface SubscriptionStore {
  get(id: string): Promise<SubscriptionRecord | null>;
  put(record: SubscriptionRecord): Promise<void>;
  delete(id: string): Promise<void>;
  /** Ids of every stored subscription. */
  list(): Promise<string[]>;
}

/** Stable, non-reversible id for an endpoint: SHA-256 hex. */
export function subscriptionId(endpoint: string): string {
  return createHash('sha256').update(endpoint, 'utf8').digest('hex');
}

const ID = /^[0-9a-f]{64}$/;
export const pathnameFor = (id: string): string => `${SUBS_PREFIX}${id}.json`;

export function idFromPathname(pathname: string): string | null {
  if (!pathname.startsWith(SUBS_PREFIX) || !pathname.endsWith('.json')) return null;
  const id = pathname.slice(SUBS_PREFIX.length, -'.json'.length);
  return ID.test(id) ? id : null;
}

export class MemoryStore implements SubscriptionStore {
  readonly docs = new Map<string, string>();

  async get(id: string): Promise<SubscriptionRecord | null> {
    const raw = this.docs.get(id);
    return raw ? (JSON.parse(raw) as SubscriptionRecord) : null;
  }
  async put(record: SubscriptionRecord): Promise<void> {
    this.docs.set(record.id, JSON.stringify(record));
  }
  async delete(id: string): Promise<void> {
    this.docs.delete(id);
  }
  async list(): Promise<string[]> {
    return [...this.docs.keys()];
  }
}

export type BlobAccess = 'private' | 'public';

/**
 * Vercel Blob (@vercel/blob v2). Credentials come from the SDK's own environment variables
 * (BLOB_READ_WRITE_TOKEN, or VERCEL_OIDC_TOKEN + BLOB_STORE_ID). Private access is the default:
 * the SDK reads private blobs server-side with `get(pathname, { access: 'private' })`.
 */
export class BlobStore implements SubscriptionStore {
  constructor(private readonly access: BlobAccess = 'private') {}

  private sdk() {
    return import('@vercel/blob');
  }

  async get(id: string): Promise<SubscriptionRecord | null> {
    const { get } = await this.sdk();
    const res = await get(pathnameFor(id), { access: this.access, useCache: false });
    if (!res || res.statusCode !== 200) return null;
    const text = await new Response(res.stream).text();
    try {
      const rec = JSON.parse(text) as SubscriptionRecord;
      return rec && rec.id === id ? rec : null;
    } catch {
      return null;
    }
  }

  async put(record: SubscriptionRecord): Promise<void> {
    const { put } = await this.sdk();
    await put(pathnameFor(record.id), JSON.stringify(record), {
      access: this.access,
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json',
      cacheControlMaxAge: 60,
    });
  }

  async delete(id: string): Promise<void> {
    const { del } = await this.sdk();
    await del(pathnameFor(id));
  }

  async list(): Promise<string[]> {
    const { list } = await this.sdk();
    const ids: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 20; page++) {
      const res = await list({ prefix: SUBS_PREFIX, cursor, limit: 1000 });
      for (const b of res.blobs) {
        const id = idFromPathname(b.pathname);
        if (id) ids.push(id);
      }
      if (!res.hasMore || !res.cursor) break;
      cursor = res.cursor;
    }
    return ids;
  }
}
