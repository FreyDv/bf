import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTVerifyGetKey } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { Auth0AccessTokenVerifier, auth0TokenSettings } from './auth0-access-token.adapter.js';

const SETTINGS = { domain: 'tenant.example.com', audience: 'https://cp.malinina.ca/api' };
let keys: JWTVerifyGetKey;
let sign: (claims: Record<string, unknown>, options?: { expiresIn?: string }) => Promise<string>;
let foreign: (claims: Record<string, unknown>) => Promise<string>;

beforeAll(async () => {
  const own = await generateKeyPair('RS256');
  const other = await generateKeyPair('RS256');
  keys = createLocalJWKSet({
    keys: [{ ...(await exportJWK(own.publicKey)), kid: 'k1', alg: 'RS256' }],
  });
  const token =
    (key: CryptoKey) =>
    (claims: Record<string, unknown>, options: { expiresIn?: string } = {}) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
        .setIssuedAt()
        .setExpirationTime(options.expiresIn ?? '5m')
        .sign(key);
  sign = token(own.privateKey);
  foreign = token(other.privateKey);
});

const verifier = () => new Auth0AccessTokenVerifier(SETTINGS, keys);
const valid = { iss: 'https://tenant.example.com/', aud: SETTINGS.audience, sub: 'auth0|1' };

describe('Auth0AccessTokenVerifier (ADR-031 item 31)', () => {
  it('gives the subject of a token of this tenant for the API cpbe', async () => {
    expect(await verifier().subjectOf(await sign(valid))).toBe('auth0|1');
  });

  it('proves nobody with another issuer, another audience, an expired token or a foreign key', async () => {
    const refused = [
      await sign({ ...valid, iss: 'https://evil.example.com/' }),
      await sign({ ...valid, aud: 'https://malinina.ca/api' }),
      await sign(valid, { expiresIn: '-1m' }),
      await foreign(valid),
      'not-a-jwt',
    ];
    for (const token of refused) expect(await verifier().subjectOf(token)).toBeNull();
  });

  it('proves nobody without a subject', async () => {
    expect(await verifier().subjectOf(await sign({ iss: valid.iss, aud: valid.aud }))).toBeNull();
  });

  it('throws when the key set cannot be read: an outage is not a guest', async () => {
    const down: JWTVerifyGetKey = () => Promise.reject(new Error('jwks unreachable'));
    const outage = new Auth0AccessTokenVerifier(SETTINGS, down);
    await expect(outage.subjectOf(await sign(valid))).rejects.toThrow('jwks unreachable');
  });
});

describe('auth0TokenSettings', () => {
  it('needs both settings and a bare host name', () => {
    expect(() => auth0TokenSettings({ AUTH0_DOMAIN: 'x.auth0.com' })).toThrow(/required/);
    expect(() =>
      auth0TokenSettings({ AUTH0_DOMAIN: 'https://x.auth0.com', AUTH0_AUDIENCE: 'a' }),
    ).toThrow(/host name/);
    expect(auth0TokenSettings({ AUTH0_DOMAIN: ' x.auth0.com ', AUTH0_AUDIENCE: 'a' })).toEqual({
      domain: 'x.auth0.com',
      audience: 'a',
    });
  });
});
