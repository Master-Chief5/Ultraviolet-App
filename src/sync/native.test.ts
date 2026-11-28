import { describe, expect, it } from 'vitest';
import { appAuthUrl, challengeFor, parseAuthCallback, randomToken } from './native';
import { parseSiteOrigin } from './account';

describe('app sign-in helpers', () => {
  const pending = { verifier: 'v'.repeat(43), state: 'state-123456789012', createdAt: new Date().toISOString() };

  it('accepts only our deep link with the pending state', () => {
    expect(parseAuthCallback(`selah://auth?code=abc&state=${pending.state}`, pending)).toEqual({ ok: true, code: 'abc' });
    expect(parseAuthCallback('selah://auth?code=abc&state=other', pending)).toEqual({ ok: false, reason: 'state-mismatch' });
    expect(parseAuthCallback('selah://auth?code=abc&state=x', null)).toEqual({ ok: false, reason: 'no-pending' });
    expect(parseAuthCallback('https://evil.example/auth?code=abc', pending)).toEqual({ ok: false, reason: 'not-ours' });
    const old = { ...pending, createdAt: new Date(Date.now() - 3_600_000).toISOString() };
    expect(parseAuthCallback(`selah://auth?code=abc&state=${pending.state}`, old)).toEqual({ ok: false, reason: 'no-pending' });
  });

  it('builds a PKCE S256 challenge and the browser URL', async () => {
    // RFC 7636 appendix B
    expect(await challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
    expect(randomToken(32)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(appAuthUrl('https://s.example', 'c', 's')).toBe('https://s.example/auth/app?challenge=c&state=s');
  });

  it('validates the site address', () => {
    expect(parseSiteOrigin('selah.example.com/x')).toBe('https://selah.example.com');
    expect(parseSiteOrigin('http://selah.example.com')).toBeNull();
    expect(parseSiteOrigin('nope')).toBeNull();
  });
});
