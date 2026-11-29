/**
 * Configuration of the sign-in + sync service. Public values come from selah.cloud.json at the
 * repository root (committed); the environment variables GOOGLE_CLIENT_ID, SITE_ORIGIN and
 * ALLOWED_EMAILS override them when set. Storage needs BLOB_READ_WRITE_TOKEN (or BLOB_STORE_ID).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Env } from '../config.js';

export interface CloudFile {
  googleClientId?: unknown;
  siteOrigin?: unknown;
  allowedEmails?: unknown;
}

export interface CloudConfig {
  googleClientId: string;
  /** e.g. "https://selah.example" — '' when unknown */
  siteOrigin: string;
  /** Lower-cased; empty = anyone (up to MAX_ACCOUNTS) */
  allowedEmails: string[];
  storage: boolean;
  /** SESSION_SECRET when set (otherwise a key is generated and kept in the blob store) */
  sessionSecret: string | null;
}

/** Reads selah.cloud.json (bundled with the functions via vercel.json includeFiles). Never throws. */
export function readCloudFile(): CloudFile {
  for (const path of [join(process.cwd(), 'selah.cloud.json'), new URL('../../../selah.cloud.json', import.meta.url)]) {
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as CloudFile;
    } catch {
      /* try the next location */
    }
  }
  return {};
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export function normalizeOrigin(v: string): string {
  if (!v) return '';
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && u.hostname === 'localhost')) return '';
    return u.origin;
  } catch {
    return '';
  }
}

function emails(v: unknown): string[] {
  const list = typeof v === 'string' ? v.split(/[,\s]+/) : Array.isArray(v) ? v : [];
  return [...new Set(list.map((e) => str(e).toLowerCase()).filter((e) => e.includes('@')))];
}

export function readCloudConfig(env: Env = process.env, file: CloudFile = readCloudFile()): CloudConfig {
  return {
    googleClientId: str(env.GOOGLE_CLIENT_ID) || str(file.googleClientId),
    siteOrigin: normalizeOrigin(str(env.SITE_ORIGIN) || str(file.siteOrigin)),
    allowedEmails: env.ALLOWED_EMAILS?.trim() ? emails(env.ALLOWED_EMAILS) : emails(file.allowedEmails),
    storage: Boolean(env.BLOB_READ_WRITE_TOKEN?.trim() || env.BLOB_STORE_ID?.trim()),
    sessionSecret: env.SESSION_SECRET && env.SESSION_SECRET.trim().length >= 32 ? env.SESSION_SECRET.trim() : null,
  };
}

export const cloudEnabled = (c: CloudConfig): boolean => Boolean(c.googleClientId) && c.storage;

export function emailAllowed(c: CloudConfig, email: string): boolean {
  return c.allowedEmails.length === 0 || c.allowedEmails.includes(email.toLowerCase());
}
