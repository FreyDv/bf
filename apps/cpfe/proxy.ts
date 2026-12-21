import { withCsp } from '@bf/next-csp';
import { auth0 } from './lib/auth0';

// The bucket of the plates' photos, whose signed links the card of a plate shows (ADR-033 items 5, 15); unset where
// photos are off (locally without Spaces keys).
const photos = process.env['SPOT_PHOTOS_ORIGIN']?.trim();

// The Auth0 SDK answers its own routes (/auth/*); every other request gets the CSP nonce (ADR-011, ADR-031 item 28).
export const proxy = withCsp((request) => auth0.middleware(request), {
  imgSrc: photos === undefined || photos === '' ? [] : [photos],
});

// Next reads `config` from this file without running it, so the object stays a literal here: `next build` refuses a
// re-exported one ("It mustn't be reexported").
export const config = {
  matcher: [
    {
      // Static assets and the favicon carry no document to protect; prefetches render no page here.
      // A path that matches nothing (a 404) still goes through the proxy, so its error page gets the header.
      source: '/((?!_next/static|_next/image|favicon.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
