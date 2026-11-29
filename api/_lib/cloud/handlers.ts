/**
 * Google sign-in + cloud sync handlers (api/cloud/*), written against injected dependencies like
 * the push handlers in ../handlers.ts.
 *
 *   GET    /api/cloud/config  → { enabled, googleClientId }
 *   POST   /api/cloud/auth    { action: 'google', credential, app? } | { action: 'exchange', code, verifier } | { action: 'refresh' }
 *   GET    /api/cloud/sync    → { ok, version, updatedAt, doc }
 *   PUT    /api/cloud/sync    { baseVersion, doc } → { ok, version } | 409 { ok:false, error:'conflict', version, doc }
 *   DELETE /api/cloud/sync    → { ok }
 */
import { HttpError, clientIp, fail, json, methodNotAllowed, readJson } from '../http.js';
import type { RateLimiter } from '../ratelimit.js';
import { cloudEnabled, emailAllowed, type CloudConfig } from './config.js';
import { userId, type CloudStore } from './store.js';
import {
  challengeOf,
  keyBytes,
  randomKey,
  signCode,
  signSession,
  verifyOwn,
  type GoogleUser,
  type GoogleVerifier,
} from './tokens.js';

export interface CloudDeps {
  config: CloudConfig;
  store: CloudStore;
  google: GoogleVerifier;
  now: () => Date;
  limiter: RateLimiter;
  log: (event: string, data?: Record<string, unknown>) => void;
}

type Handler = (request: Request, deps: CloudDeps) => Promise<Response>;

/** Hard cap on accounts when no allow-list is configured (personal app). */
export const MAX_ACCOUNTS = 50;
/** Largest sync document accepted. */
export const MAX_DOC_BYTES = 4 * 1024 * 1024;
const AUTH_BODY_BYTES = 8 * 1024;
/** Fixed origins of the native app shells (Capacitor on Android / iOS). */
export const APP_ORIGINS = ['https://localhost', 'capacitor://localhost'];

// ─────────────────────────────── CORS ───────────────────────────────

function allowedOrigin(request: Request, config: CloudConfig): string | null {
  const origin = request.headers.get('origin');
  if (!origin) return null;
  if (APP_ORIGINS.includes(origin) || (config.siteOrigin && origin === config.siteOrigin)) return origin;
  try {
    if (new URL(origin).host === new URL(request.url).host) return origin;
  } catch {
    /* ignore */
  }
  return null;
}

function withCors(res: Response, origin: string | null): Response {
  if (!origin) return res;
  const headers = new Headers(res.headers);
  headers.set('access-control-allow-origin', origin);
  headers.set('vary', 'Origin');
  return new Response(res.body, { status: res.status, headers });
}

/** Error boundary + CORS + preflight, shared by the three routes. */
function route(name: string, methods: string, fn: Handler): Handler {
  return async (request, deps) => {
    const origin = allowedOrigin(request, deps.config);
    if (request.headers.get('origin') && !origin) return fail(403, 'origin-not-allowed');
    if (request.method === 'OPTIONS') {
      return withCors(
        new Response(null, {
          status: 204,
          headers: {
            'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
            'access-control-allow-headers': 'Authorization, Content-Type',
            'access-control-max-age': '600',
            'cache-control': 'no-store',
          },
        }),
        origin,
      );
    }
    if (!methods.split(', ').includes(request.method)) return withCors(methodNotAllowed(`${methods}, OPTIONS`), origin);
    try {
      return withCors(await fn(request, deps), origin);
    } catch (err) {
      if (err instanceof HttpError) return withCors(fail(err.status, err.code), origin);
      deps.log(`${name}:error`, { message: err instanceof Error ? err.message.slice(0, 200) : 'unknown' });
      return withCors(fail(500, 'internal-error'), origin);
    }
  };
}

function limited(request: Request, deps: CloudDeps): Response | null {
  const wait = deps.limiter.hit(clientIp(request));
  return wait > 0 ? fail(429, 'rate-limited', { 'retry-after': String(wait) }) : null;
}

// Session key: SESSION_SECRET, otherwise generated once and kept in the private blob store.
let cachedKey: { store: CloudStore; key: Uint8Array } | null = null;
async function sessionKey(deps: CloudDeps): Promise<Uint8Array> {
  if (deps.config.sessionSecret) return keyBytes(deps.config.sessionSecret);
  if (cachedKey?.store === deps.store) return cachedKey.key;
  const key = keyBytes(await deps.store.sessionKey(randomKey()));
  cachedKey = { store: deps.store, key };
  return key;
}

const bearer = (request: Request): string | null => {
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '');
  return m ? m[1] : null;
};

async function authed(request: Request, deps: CloudDeps): Promise<GoogleUser> {
  const token = bearer(request);
  if (!token) throw new HttpError(401, 'unauthorized');
  const v = await verifyOwn(token, 'session', await sessionKey(deps), deps.now());
  if (!v) throw new HttpError(401, 'unauthorized');
  if (!emailAllowed(deps.config, v.user.email)) throw new HttpError(403, 'account-not-allowed');
  return v.user;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const B64URL = /^[A-Za-z0-9_-]{16,128}$/;

// ─────────────────────────────── GET /api/cloud/config ───────────────────────────────

export const handleCloudConfig: Handler = route('cloud-config', 'GET, HEAD', async (_request, deps) => {
  const enabled = cloudEnabled(deps.config);
  return json({ enabled, googleClientId: enabled ? deps.config.googleClientId : null });
});

// ─────────────────────────────── POST /api/cloud/auth ───────────────────────────────

/** Recently used one-time codes (per instance; codes also expire after 3 minutes). */
const usedCodes = new Map<string, number>();
function useCode(jti: string, now: number): boolean {
  for (const [k, t] of usedCodes) if (t < now) usedCodes.delete(k);
  if (usedCodes.has(jti)) return false;
  usedCodes.set(jti, now + 10 * 60_000);
  return true;
}

async function issue(user: GoogleUser, deps: CloudDeps): Promise<Response> {
  const { token, expiresAt } = await signSession(user, await sessionKey(deps), deps.now());
  return json({ ok: true, token, expiresAt, user });
}

export const handleCloudAuth: Handler = route('cloud-auth', 'POST', async (request, deps) => {
  if (!cloudEnabled(deps.config)) return fail(503, 'sync-not-configured');
  const early = limited(request, deps);
  if (early) return early;
  const body = await readJson(request, AUTH_BODY_BYTES);
  if (!isObj(body)) return fail(400, 'body must be a JSON object');

  if (body.action === 'google') {
    if (typeof body.credential !== 'string' || body.credential.length > 4096) return fail(400, 'credential is required');
    let app: { challenge: string; state: string } | null = null;
    if (body.app !== undefined && body.app !== null) {
      const a = body.app;
      if (!isObj(a) || typeof a.challenge !== 'string' || !B64URL.test(a.challenge) || typeof a.state !== 'string' || !B64URL.test(a.state)) {
        return fail(400, 'app.challenge and app.state are required');
      }
      app = { challenge: a.challenge, state: a.state };
    }
    let user: GoogleUser;
    try {
      user = await deps.google.verify(body.credential, deps.config.googleClientId);
    } catch {
      return fail(401, 'invalid-credential');
    }
    if (!emailAllowed(deps.config, user.email)) {
      deps.log('auth:not-allowed');
      return fail(403, 'account-not-allowed');
    }
    if (deps.config.allowedEmails.length === 0 && !(await deps.store.getDoc(userId(user.sub)))) {
      if ((await deps.store.countUsers()) >= MAX_ACCOUNTS) return fail(403, 'too-many-accounts');
    }
    deps.log('auth:google', { app: Boolean(app) });
    if (app) return json({ ok: true, code: await signCode(user, app.challenge, await sessionKey(deps), deps.now()) });
    return issue(user, deps);
  }

  if (body.action === 'exchange') {
    if (typeof body.code !== 'string' || body.code.length > 4096) return fail(400, 'code is required');
    if (typeof body.verifier !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(body.verifier)) return fail(400, 'verifier is required');
    const v = await verifyOwn(body.code, 'code', await sessionKey(deps), deps.now());
    if (!v || !v.jti || !v.challenge) return fail(400, 'invalid-code');
    if (challengeOf(body.verifier) !== v.challenge) return fail(400, 'invalid-code');
    if (!useCode(v.jti, deps.now().getTime())) return fail(400, 'invalid-code');
    if (!emailAllowed(deps.config, v.user.email)) return fail(403, 'account-not-allowed');
    return issue(v.user, deps);
  }

  if (body.action === 'refresh') return issue(await authed(request, deps), deps);

  return fail(400, 'unknown action');
});

// ─────────────────────────────── /api/cloud/sync ───────────────────────────────

export const handleCloudSync: Handler = route('cloud-sync', 'GET, PUT, DELETE', async (request, deps) => {
  if (!cloudEnabled(deps.config)) return fail(503, 'sync-not-configured');
  const early = limited(request, deps);
  if (early) return early;
  const user = await authed(request, deps);
  const id = userId(user.sub);

  if (request.method === 'GET') {
    const hit = await deps.store.getDoc(id);
    return json({ ok: true, version: hit?.value.version ?? 0, updatedAt: hit?.value.updatedAt ?? null, doc: hit?.value.doc ?? null });
  }

  if (request.method === 'DELETE') {
    await deps.store.deleteDoc(id);
    deps.log('sync:deleted');
    return json({ ok: true });
  }

  const body = await readJson(request, MAX_DOC_BYTES);
  if (!isObj(body)) return fail(400, 'body must be a JSON object');
  const { baseVersion, doc } = body;
  if (typeof baseVersion !== 'number' || !Number.isInteger(baseVersion) || baseVersion < 0) return fail(400, 'baseVersion must be an integer');
  if (!isObj(doc) || typeof doc.schema !== 'number') return fail(400, 'doc must be an object with a numeric schema');

  const hit = await deps.store.getDoc(id);
  const current = hit?.value.version ?? 0;
  const conflict = () => json({ ok: false, error: 'conflict', version: hit?.value.version ?? 0, doc: hit?.value.doc ?? null }, 409);
  if (baseVersion !== current) return conflict();
  if (!hit && deps.config.allowedEmails.length === 0 && (await deps.store.countUsers()) >= MAX_ACCOUNTS) {
    return fail(403, 'too-many-accounts');
  }
  const version = current + 1;
  const written = await deps.store.putDoc(id, { version, updatedAt: deps.now().toISOString(), doc }, hit?.etag ?? null);
  if (!written) {
    const latest = await deps.store.getDoc(id);
    return json({ ok: false, error: 'conflict', version: latest?.value.version ?? 0, doc: latest?.value.doc ?? null }, 409);
  }
  return json({ ok: true, version });
});
