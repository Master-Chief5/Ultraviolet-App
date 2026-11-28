/**
 * Storage of each account's sync document (one private blob per account at
 * sync/users/<sha256(sub)>.json) and of the generated session key (sync/_keys/session.json).
 * In-memory implementation for tests; Vercel Blob implementation with conditional writes.
 */
import { createHash } from 'node:crypto';

export const USERS_PREFIX = 'sync/users/';
export const KEY_PATH = 'sync/_keys/session.json';

export interface StoredDoc {
  version: number;
  updatedAt: string;
  doc: Record<string, unknown>;
}

export interface Versioned<T> {
  value: T;
  /** Opaque tag for conditional writes */
  etag: string;
}

export interface CloudStore {
  getDoc(userId: string): Promise<Versioned<StoredDoc> | null>;
  /** Writes when the stored tag still equals `etag` (null = only if absent). False on conflict. */
  putDoc(userId: string, value: StoredDoc, etag: string | null): Promise<boolean>;
  deleteDoc(userId: string): Promise<void>;
  countUsers(): Promise<number>;
  /** The session key, creating it from `fresh` when absent (first writer wins). */
  sessionKey(fresh: string): Promise<string>;
}

/** Stable, non-reversible id for a Google account. */
export const userId = (sub: string): string => createHash('sha256').update(`google:${sub}`, 'utf8').digest('hex');

export const docPath = (id: string): string => `${USERS_PREFIX}${id}.json`;

export class MemoryCloudStore implements CloudStore {
  readonly docs = new Map<string, { raw: string; etag: string }>();
  key: string | null = null;
  private n = 0;

  async getDoc(id: string) {
    const hit = this.docs.get(id);
    return hit ? { value: JSON.parse(hit.raw) as StoredDoc, etag: hit.etag } : null;
  }
  async putDoc(id: string, value: StoredDoc, etag: string | null) {
    const hit = this.docs.get(id);
    if ((hit?.etag ?? null) !== etag) return false;
    this.docs.set(id, { raw: JSON.stringify(value), etag: `e${++this.n}` });
    return true;
  }
  async deleteDoc(id: string) {
    this.docs.delete(id);
  }
  async countUsers() {
    return this.docs.size;
  }
  async sessionKey(fresh: string) {
    this.key ??= fresh;
    return this.key;
  }
}

function isConflict(err: unknown): boolean {
  const name = err instanceof Error ? err.name + ' ' + err.constructor.name : '';
  const msg = err instanceof Error ? err.message : '';
  return /PreconditionFailed/i.test(name) || /precondition|already exists/i.test(msg);
}

/** Vercel Blob (@vercel/blob v2), private access, conditional writes with ifMatch / allowOverwrite: false. */
export class BlobCloudStore implements CloudStore {
  private sdk() {
    return import('@vercel/blob');
  }

  private async read(pathname: string): Promise<{ text: string; etag: string } | null> {
    const { get } = await this.sdk();
    try {
      const res = await get(pathname, { access: 'private', useCache: false });
      if (!res || res.statusCode !== 200) return null;
      return { text: await new Response(res.stream).text(), etag: res.blob.etag };
    } catch (err) {
      if (err instanceof Error && /not found/i.test(err.message + err.name)) return null;
      throw err;
    }
  }

  private async write(pathname: string, body: string, etag: string | null): Promise<boolean> {
    const { put } = await this.sdk();
    try {
      await put(pathname, body, {
        access: 'private',
        addRandomSuffix: false,
        contentType: 'application/json',
        cacheControlMaxAge: 60,
        ...(etag ? { ifMatch: etag } : { allowOverwrite: false }),
      });
      return true;
    } catch (err) {
      if (isConflict(err)) return false;
      throw err;
    }
  }

  async getDoc(id: string) {
    const hit = await this.read(docPath(id));
    if (!hit) return null;
    try {
      return { value: JSON.parse(hit.text) as StoredDoc, etag: hit.etag };
    } catch {
      return null;
    }
  }

  putDoc(id: string, value: StoredDoc, etag: string | null) {
    return this.write(docPath(id), JSON.stringify(value), etag);
  }

  async deleteDoc(id: string) {
    const { del } = await this.sdk();
    await del(docPath(id));
  }

  async countUsers() {
    const { list } = await this.sdk();
    let n = 0;
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      const res = await list({ prefix: USERS_PREFIX, cursor, limit: 1000 });
      n += res.blobs.length;
      if (!res.hasMore || !res.cursor) break;
      cursor = res.cursor;
    }
    return n;
  }

  async sessionKey(fresh: string) {
    const existing = await this.read(KEY_PATH);
    if (existing) return (JSON.parse(existing.text) as { key: string }).key;
    if (await this.write(KEY_PATH, JSON.stringify({ key: fresh, createdAt: new Date().toISOString() }), null)) return fresh;
    const again = await this.read(KEY_PATH);
    if (!again) throw new Error('session key unavailable');
    return (JSON.parse(again.text) as { key: string }).key;
  }
}
