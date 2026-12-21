import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { AccessTokenVerifier } from '../application/ports/access-token.port.js';

/** Where cpbe checks access tokens (ADR-031 item 31): the tenant and the identifier of the API `cpbe` in it. */
export interface Auth0TokenSettings {
  readonly domain: string;
  readonly audience: string;
}

/** Reads AUTH0_DOMAIN and AUTH0_AUDIENCE once, at startup: without them cpbe cannot tell anyone apart, so it stops. */
export function auth0TokenSettings(env: NodeJS.ProcessEnv = process.env): Auth0TokenSettings {
  const domain = env['AUTH0_DOMAIN']?.trim() ?? '';
  const audience = env['AUTH0_AUDIENCE']?.trim() ?? '';
  if (domain === '' || audience === '') {
    throw new Error(
      'AUTH0_DOMAIN and AUTH0_AUDIENCE are required: cpbe verifies the access tokens of cpfe',
    );
  }
  if (!/^[a-z0-9.-]+$/i.test(domain))
    throw new Error('AUTH0_DOMAIN is a host name, without a scheme or path');
  return { domain, audience };
}

// What a token that proves nobody fails with; anything else (the key set cannot be fetched, a timeout) is an outage.
const REFUSALS = [
  errors.JWTExpired,
  errors.JWTClaimValidationFailed,
  errors.JWTInvalid,
  errors.JWSInvalid,
  errors.JWSSignatureVerificationFailed,
  errors.JWKSNoMatchingKey,
  errors.JWKSMultipleMatchingKeys,
  errors.JOSEAlgNotAllowed,
  errors.JOSENotSupported,
];

/**
 * The Auth0 access token, checked with `jose` (ADR-031 item 31): RS256 against the tenant's key set, which `jose`
 * caches and refetches on an unknown key id, so Auth0 is not called per request; then `iss`, `aud` and `exp`.
 */
export class Auth0AccessTokenVerifier implements AccessTokenVerifier {
  private readonly issuer: string;

  constructor(
    private readonly settings: Auth0TokenSettings,
    private readonly keys: JWTVerifyGetKey = createRemoteJWKSet(
      new URL(`https://${settings.domain}/.well-known/jwks.json`),
    ),
  ) {
    this.issuer = `https://${settings.domain}/`;
  }

  async subjectOf(token: string): Promise<string | null> {
    try {
      const { payload } = await jwtVerify(token, this.keys, {
        issuer: this.issuer,
        audience: this.settings.audience,
        algorithms: ['RS256'],
      });
      return typeof payload.sub === 'string' && payload.sub !== '' ? payload.sub : null;
    } catch (error) {
      if (REFUSALS.some((refusal) => error instanceof refusal)) return null;
      throw error;
    }
  }
}
