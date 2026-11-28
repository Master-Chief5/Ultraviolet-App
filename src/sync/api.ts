/** HTTP client for /api/cloud/*. Every failure becomes a CloudError (status 0 = offline / unreachable). */
import type { CloudUser } from './account';

export class CloudError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly body?: Record<string, unknown>,
  ) {
    super(code);
  }
}

export interface Session {
  token: string;
  expiresAt: string;
  user: CloudUser;
}

export interface Remote {
  version: number;
  doc: unknown;
}

export interface CloudApi {
  config(): Promise<{ enabled: boolean; googleClientId: string | null }>;
  google(credential: string, app?: { challenge: string; state: string }): Promise<Session | { code: string }>;
  exchange(code: string, verifier: string): Promise<Session>;
  refresh(token: string): Promise<Session>;
  get(token: string): Promise<Remote>;
  /** Resolves { version } or rejects with CloudError(409, 'conflict', { version, doc }) */
  put(token: string, baseVersion: number, doc: unknown): Promise<{ version: number }>;
  del(token: string): Promise<void>;
}

export function httpApi(base: () => string | null, fetcher: typeof fetch = (...a) => fetch(...a)): CloudApi {
  async function call<T>(path: string, init: { method?: string; token?: string; body?: unknown } = {}): Promise<T> {
    const b = base();
    if (b === null) throw new CloudError(0, 'no-site');
    let res: Response;
    try {
      res = await fetcher(`${b}/api/cloud/${path}`, {
        method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
        headers: {
          ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        cache: 'no-store',
      });
    } catch {
      throw new CloudError(0, 'offline');
    }
    let body: Record<string, unknown> | null = null;
    try {
      body = (await res.json()) as Record<string, unknown>;
    } catch {
      /* not JSON (e.g. the dev server's index.html) */
    }
    if (!res.ok || !body) throw new CloudError(res.status || 500, String(body?.error ?? 'bad-response'), body ?? undefined);
    return body as T;
  }

  return {
    config: async () => {
      const r = await call<{ enabled?: unknown; googleClientId?: unknown }>('config');
      return { enabled: r.enabled === true, googleClientId: typeof r.googleClientId === 'string' ? r.googleClientId : null };
    },
    google: (credential, app) => call('auth', { body: { action: 'google', credential, ...(app ? { app } : {}) } }),
    exchange: (code, verifier) => call('auth', { body: { action: 'exchange', code, verifier } }),
    refresh: (token) => call('auth', { token, body: { action: 'refresh' } }),
    get: (token) => call('sync', { token }),
    put: (token, baseVersion, doc) => call('sync', { method: 'PUT', token, body: { baseVersion, doc } }),
    del: async (token) => {
      await call('sync', { method: 'DELETE', token });
    },
  };
}
