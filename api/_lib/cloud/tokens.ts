/**
 * Google ID-token verification (behind an interface so tests can inject a fake) and our own
 * HS256 tokens: the 90-day session token and the 3-minute one-time app sign-in code.
 */
import { createHash, randomBytes } from 'node:crypto';
import { SignJWT, createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';

export interface GoogleUser {
  sub: string;
  email: string;
  name: string;
  picture: string;
}

export interface GoogleVerifier {
  /** Resolves with the verified user, or rejects. */
  verify(credential: string, clientId: string): Promise<GoogleUser>;
}

const clean = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '';

/** Signature against Google's JWKS, issuer, audience, expiry and email_verified. */
export function googleVerifier(): GoogleVerifier {
  const jwks = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
  return {
    async verify(credential, clientId) {
      const { payload } = await jwtVerify(credential, jwks, {
        issuer: ['accounts.google.com', 'https://accounts.google.com'],
        audience: clientId,
        algorithms: ['RS256'],
        clockTolerance: 30,
      });
      return userFromClaims(payload);
    },
  };
}

export function userFromClaims(p: JWTPayload & Record<string, unknown>): GoogleUser {
  if (typeof p.sub !== 'string' || !p.sub) throw new Error('no subject');
  if (typeof p.email !== 'string' || !p.email.includes('@')) throw new Error('no email');
  if (p.email_verified !== true && p.email_verified !== 'true') throw new Error('email not verified');
  const picture = clean(p.picture, 500);
  return {
    sub: p.sub,
    email: p.email.toLowerCase(),
    name: clean(p.name, 80),
    picture: picture.startsWith('https://') ? picture : '',
  };
}

export const SESSION_DAYS = 90;
export const CODE_SECONDS = 180;
const ISSUER = 'selah';

export const randomKey = (): string => randomBytes(32).toString('base64url');
export const keyBytes = (secret: string): Uint8Array => new TextEncoder().encode(secret);
export const challengeOf = (verifier: string): string => createHash('sha256').update(verifier, 'utf8').digest('base64url');

export async function signSession(user: GoogleUser, key: Uint8Array, now: Date): Promise<{ token: string; expiresAt: string }> {
  const iat = Math.floor(now.getTime() / 1000);
  const exp = iat + SESSION_DAYS * 86_400;
  const token = await new SignJWT({ typ: 'session', email: user.email, name: user.name, picture: user.picture })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISSUER)
    .setSubject(user.sub)
    .setIssuedAt(iat)
    .setExpirationTime(exp)
    .sign(key);
  return { token, expiresAt: new Date(exp * 1000).toISOString() };
}

export async function signCode(user: GoogleUser, challenge: string, key: Uint8Array, now: Date): Promise<string> {
  const iat = Math.floor(now.getTime() / 1000);
  return new SignJWT({ typ: 'code', ch: challenge, email: user.email, name: user.name, picture: user.picture })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISSUER)
    .setSubject(user.sub)
    .setJti(randomBytes(12).toString('base64url'))
    .setIssuedAt(iat)
    .setExpirationTime(iat + CODE_SECONDS)
    .sign(key);
}

export interface Verified {
  user: GoogleUser;
  jti?: string;
  challenge?: string;
}

/** Verifies one of our tokens of the given type; null when invalid or expired. */
export async function verifyOwn(token: string, typ: 'session' | 'code', key: Uint8Array, now: Date): Promise<Verified | null> {
  try {
    const { payload } = await jwtVerify(token, key, {
      issuer: ISSUER,
      algorithms: ['HS256'],
      currentDate: now,
    });
    if (payload.typ !== typ || typeof payload.sub !== 'string') return null;
    return {
      user: {
        sub: payload.sub,
        email: String(payload.email ?? ''),
        name: String(payload.name ?? ''),
        picture: String(payload.picture ?? ''),
      },
      jti: payload.jti,
      challenge: typeof payload.ch === 'string' ? payload.ch : undefined,
    };
  } catch {
    return null;
  }
}
