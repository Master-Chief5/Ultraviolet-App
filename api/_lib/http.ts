/** Small Web-standard Request/Response helpers shared by the handlers. */
import { MAX_BODY_BYTES } from './constants.js';

const BASE_HEADERS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

export function json(body: unknown, status = 200, extra?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...BASE_HEADERS, ...extra },
  });
}

export const fail = (status: number, error: string, extra?: Record<string, string>): Response =>
  json({ ok: false, error }, status, extra);

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

export function methodNotAllowed(allowed: string): Response {
  return fail(405, 'method-not-allowed', { allow: allowed });
}

/**
 * Same-origin guard for browser calls. Browsers always send Origin on POST fetches; it must name
 * this deployment's host. Sec-Fetch-Site, when present, must be same-origin. No CORS headers are
 * ever sent, so other sites cannot read responses either.
 */
export function sameOrigin(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const origin = request.headers.get('origin');
  if (!origin) return false;
  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  const hosts = new Set<string>();
  try {
    hosts.add(new URL(request.url).host.toLowerCase());
  } catch {
    /* ignore */
  }
  for (const h of [request.headers.get('x-forwarded-host'), request.headers.get('host')]) {
    if (h) hosts.add(h.split(',')[0].trim().toLowerCase());
  }
  return hosts.has(originHost);
}

/** Reads a JSON body with a hard byte cap (checks Content-Length first, then counts while streaming). */
export async function readJson(request: Request, maxBytes = MAX_BODY_BYTES): Promise<unknown> {
  const type = request.headers.get('content-type') ?? '';
  if (!/^application\/json\b/i.test(type)) throw new HttpError(415, 'content-type must be application/json');
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new HttpError(413, 'body-too-large');
  if (!request.body) throw new HttpError(400, 'body is required');

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new HttpError(413, 'body-too-large');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new HttpError(400, 'body must be valid JSON');
  }
}

/** Best-effort client IP (Vercel sets x-forwarded-for / x-real-ip). */
export function clientIp(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim().slice(0, 64);
  return (request.headers.get('x-real-ip') ?? 'unknown').slice(0, 64);
}
