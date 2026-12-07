import { Auth0Client } from '@auth0/nextjs-auth0/server';

// Reads AUTH0_DOMAIN, AUTH0_CLIENT_ID, AUTH0_CLIENT_SECRET, AUTH0_SECRET and APP_BASE_URL from the environment
// (ADR-031). Without them the SDK only logs a warning, so `next build` in CI and in the image still passes.
// No /auth/access-token: a token for cpbe is read on the server (getAccessToken), never handed to browser scripts.
// The audience is the cpbe API: only a token for it carries the email claim post-login sets (specs/customer-access).
export const auth0 = new Auth0Client({
  enableAccessTokenEndpoint: false,
  authorizationParameters: { audience: 'https://cp.malinina.ca/api' },
});
