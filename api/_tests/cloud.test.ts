import { beforeEach, describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import { readCloudConfig } from '../_lib/cloud/config.js';
import { MAX_ACCOUNTS, handleCloudAuth, handleCloudConfig, handleCloudSync, type CloudDeps } from '../_lib/cloud/handlers.js';
import { MemoryCloudStore, userId } from '../_lib/cloud/store.js';
import { challengeOf, keyBytes, userFromClaims, type GoogleUser, type GoogleVerifier } from '../_lib/cloud/tokens.js';
import { memoryRateLimiter } from '../_lib/ratelimit.js';

const SITE = 'https://selah.example';
const CLIENT = 'client-123.apps.googleusercontent.com';
const ENV = { BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_test' };
const FILE = { googleClientId: CLIENT, siteOrigin: SITE, allowedEmails: [] as string[] };

const ALICE: GoogleUser = { sub: '111', email: 'alice@example.com', name: 'Alice', picture: 'https://lh3.googleusercontent.com/a' };

/** Accepts "good:<sub>:<email>" credentials for our client id, rejects everything else. */
const fakeGoogle: GoogleVerifier = {
  async verify(credential, clientId) {
    const m = /^good:(\w+):(\S+)$/.exec(credential);
    if (!m || clientId !== CLIENT) throw new Error('bad token');
    return { sub: m[1], email: m[2].toLowerCase(), name: 'N', picture: '' };
  },
};

let store: MemoryCloudStore;
let clock: Date;
let deps: CloudDeps;

function makeDeps(file: Record<string, unknown> = FILE, env: Record<string, string> = ENV): CloudDeps {
  return {
    config: readCloudConfig(env, file),
    store,
    google: fakeGoogle,
    now: () => clock,
    limiter: memoryRateLimiter(1000, 60_000),
    log: () => undefined,
  };
}

beforeEach(() => {
  store = new MemoryCloudStore();
  clock = new Date('2026-11-28T10:00:00Z');
  deps = makeDeps();
});

const req = (path: string, init: { method?: string; body?: unknown; token?: string; origin?: string; headers?: Record<string, string> } = {}) =>
  new Request(`${SITE}${path}`, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers: {
      ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
      ...(init.origin ? { origin: init.origin } : {}),
      ...init.headers,
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

async function call(h: typeof handleCloudAuth, r: Request) {
  const res = await h(r, deps);
  const text = await res.text();
  return { res, body: (text ? JSON.parse(text) : null) as Record<string, any> };
}

async function signIn(cred = `good:${ALICE.sub}:${ALICE.email}`) {
  return call(handleCloudAuth, req('/api/cloud/auth', { body: { action: 'google', credential: cred } }));
}

const DOC = { schema: 1, journal: { entries: [], deleted: {} } };

describe('config', () => {
  it('is enabled only with a client id and storage', async () => {
    expect((await call(handleCloudConfig, req('/api/cloud/config'))).body).toEqual({ enabled: true, googleClientId: CLIENT });
    deps = makeDeps({ ...FILE, googleClientId: '' });
    expect((await call(handleCloudConfig, req('/api/cloud/config'))).body).toEqual({ enabled: false, googleClientId: null });
    deps = makeDeps(FILE, {});
    expect((await call(handleCloudConfig, req('/api/cloud/config'))).body).toEqual({ enabled: false, googleClientId: null });
  });

  it('lets env vars override the file', () => {
    const c = readCloudConfig({ GOOGLE_CLIENT_ID: 'env-id', SITE_ORIGIN: 'https://other.example/', ALLOWED_EMAILS: 'A@x.com, b@y.com' }, FILE);
    expect(c).toMatchObject({ googleClientId: 'env-id', siteOrigin: 'https://other.example', allowedEmails: ['a@x.com', 'b@y.com'], storage: false });
  });

  it('answers "not configured" on auth and sync when disabled', async () => {
    deps = makeDeps(FILE, {});
    expect((await signIn()).res.status).toBe(503);
    const r = await call(handleCloudSync, req('/api/cloud/sync', { token: 'x' }));
    expect(r.res.status).toBe(503);
    expect(r.body.error).toBe('sync-not-configured');
  });
});

describe('google sign-in', () => {
  it('verifies the credential and returns our session token', async () => {
    const { res, body } = await signIn();
    expect(res.status).toBe(200);
    expect(body.user).toEqual({ sub: '111', email: 'alice@example.com', name: 'N', picture: '' });
    expect(typeof body.token).toBe('string');
    expect(Date.parse(body.expiresAt) - clock.getTime()).toBe(90 * 86_400_000);
    expect((await signIn('forged')).res.status).toBe(401);
  });

  it('checks email_verified and keeps only https pictures', () => {
    expect(() => userFromClaims({ sub: '1', email: 'a@b.c', email_verified: false })).toThrow();
    expect(userFromClaims({ sub: '1', email: 'A@B.c', email_verified: true, picture: 'http://x' })).toEqual({ sub: '1', email: 'a@b.c', name: '', picture: '' });
  });

  it('enforces the allow-list case-insensitively', async () => {
    deps = makeDeps({ ...FILE, allowedEmails: ['Alice@Example.com'] });
    expect((await signIn()).res.status).toBe(200);
    const other = await signIn('good:222:mallory@example.com');
    expect(other.res.status).toBe(403);
    expect(other.body.error).toBe('account-not-allowed');
  });

  it('caps the number of accounts without an allow-list', async () => {
    for (let i = 0; i < MAX_ACCOUNTS; i++) store.docs.set(userId(`u${i}`), { raw: '{}', etag: `x${i}` });
    expect((await signIn()).body.error).toBe('too-many-accounts');
  });
});

describe('app sign-in (PKCE-style code)', () => {
  const verifier = 'v'.repeat(43);
  const app = { challenge: challengeOf(verifier), state: 's'.repeat(22) };

  async function getCode() {
    const { body } = await call(handleCloudAuth, req('/api/cloud/auth', { body: { action: 'google', credential: `good:111:${ALICE.email}`, app } }));
    expect(body.ok).toBe(true);
    expect(body.token).toBeUndefined();
    return body.code as string;
  }
  const exchange = (code: string, v = verifier) =>
    call(handleCloudAuth, req('/api/cloud/auth', { origin: 'https://localhost', body: { action: 'exchange', code, verifier: v } }));

  it('exchanges a code with the right verifier, once', async () => {
    const code = await getCode();
    const good = await exchange(code);
    expect(good.res.status).toBe(200);
    expect(good.body.user.email).toBe(ALICE.email);
    expect(good.res.headers.get('access-control-allow-origin')).toBe('https://localhost');
    expect((await exchange(code)).res.status).toBe(400);
  });

  it('rejects a wrong verifier and an expired code', async () => {
    const code = await getCode();
    expect((await exchange(code, 'w'.repeat(43))).body.error).toBe('invalid-code');
    clock = new Date(clock.getTime() + 181_000);
    expect((await exchange(code)).body.error).toBe('invalid-code');
  });

  it('does not accept a code as a session token', async () => {
    const code = await getCode();
    expect((await call(handleCloudSync, req('/api/cloud/sync', { token: code }))).res.status).toBe(401);
  });
});

describe('sessions', () => {
  it('expire after 90 days and can be refreshed before', async () => {
    const { body } = await signIn();
    clock = new Date(clock.getTime() + 80 * 86_400_000);
    const r = await call(handleCloudAuth, req('/api/cloud/auth', { token: body.token, body: { action: 'refresh' } }));
    expect(r.res.status).toBe(200);
    expect(r.body.token).not.toBe(body.token);
    clock = new Date(clock.getTime() + 11 * 86_400_000);
    expect((await call(handleCloudSync, req('/api/cloud/sync', { token: body.token }))).res.status).toBe(401);
    expect((await call(handleCloudSync, req('/api/cloud/sync', { token: r.body.token }))).res.status).toBe(200);
  });

  it('rejects tokens signed with another key and missing tokens', async () => {
    const forged = await new SignJWT({ typ: 'session' }).setProtectedHeader({ alg: 'HS256' }).setIssuer('selah').setSubject('111').setExpirationTime('1d').sign(keyBytes('x'.repeat(40)));
    expect((await call(handleCloudSync, req('/api/cloud/sync', { token: forged }))).res.status).toBe(401);
    expect((await call(handleCloudSync, req('/api/cloud/sync'))).res.status).toBe(401);
  });

  it('keeps the generated session key in the store', async () => {
    await signIn();
    expect(typeof store.key).toBe('string');
    expect(store.key!.length).toBeGreaterThanOrEqual(43);
  });
});

describe('sync', () => {
  let token: string;
  beforeEach(async () => {
    token = (await signIn()).body.token;
  });
  const put = (baseVersion: number, doc: unknown = DOC) => call(handleCloudSync, req('/api/cloud/sync', { method: 'PUT', token, body: { baseVersion, doc } }));

  it('GET → PUT → GET → 409 → DELETE', async () => {
    expect((await call(handleCloudSync, req('/api/cloud/sync', { token }))).body).toEqual({ ok: true, version: 0, updatedAt: null, doc: null });
    expect((await put(0)).body).toEqual({ ok: true, version: 1 });
    const got = await call(handleCloudSync, req('/api/cloud/sync', { token }));
    expect(got.body).toEqual({ ok: true, version: 1, updatedAt: clock.toISOString(), doc: DOC });
    expect([...store.docs.keys()]).toEqual([userId('111')]);

    const stale = await put(0, { schema: 1, other: true });
    expect(stale.res.status).toBe(409);
    expect(stale.body).toEqual({ ok: false, error: 'conflict', version: 1, doc: DOC });
    expect((await put(1, { schema: 1, other: true })).body).toEqual({ ok: true, version: 2 });

    expect((await call(handleCloudSync, req('/api/cloud/sync', { method: 'DELETE', token }))).body).toEqual({ ok: true });
    expect(store.docs.size).toBe(0);
  });

  it('validates the document and caps its size', async () => {
    expect((await put(0, { nope: 1 })).res.status).toBe(400);
    expect((await put(0, [1])).res.status).toBe(400);
    expect((await put(-1)).res.status).toBe(400);
    const big = await put(0, { schema: 1, pad: 'x'.repeat(4 * 1024 * 1024) });
    expect(big.res.status).toBe(413);
  });

  it('reports a conflict when the conditional write loses a race', async () => {
    const real = store.putDoc.bind(store);
    store.putDoc = async (id, value, etag) => {
      await real(id, { version: 1, updatedAt: 'x', doc: { schema: 1, raced: true } }, etag);
      return real(id, value, etag);
    };
    const r = await put(0);
    expect(r.res.status).toBe(409);
    expect(r.body.doc).toEqual({ schema: 1, raced: true });
  });

  it('applies the allow-list to existing sessions too', async () => {
    deps = makeDeps({ ...FILE, allowedEmails: ['someone@else.com'] });
    expect((await call(handleCloudSync, req('/api/cloud/sync', { token }))).res.status).toBe(403);
  });
});

describe('CORS', () => {
  it('answers preflights for the app shells and the site, and refuses other origins', async () => {
    for (const origin of ['https://localhost', 'capacitor://localhost', SITE]) {
      const res = await handleCloudSync(req('/api/cloud/sync', { method: 'OPTIONS', origin }), deps);
      expect(res.status).toBe(204);
      expect(res.headers.get('access-control-allow-origin')).toBe(origin);
      expect(res.headers.get('access-control-allow-methods')).toContain('PUT');
      expect(res.headers.get('access-control-allow-headers')).toBe('Authorization, Content-Type');
      expect(res.headers.get('access-control-allow-credentials')).toBeNull();
    }
    const evil = await handleCloudSync(req('/api/cloud/sync', { method: 'OPTIONS', origin: 'https://evil.example' }), deps);
    expect(evil.status).toBe(403);
    expect(evil.headers.get('access-control-allow-origin')).toBeNull();
    const cfg = await handleCloudConfig(req('/api/cloud/config', { origin: 'capacitor://localhost' }), deps);
    expect(cfg.headers.get('access-control-allow-origin')).toBe('capacitor://localhost');
  });

  it('rejects unsupported methods with 405', async () => {
    expect((await handleCloudConfig(req('/api/cloud/config', { method: 'DELETE' }), deps)).status).toBe(405);
    expect((await handleCloudAuth(req('/api/cloud/auth'), deps)).status).toBe(405);
  });
});
