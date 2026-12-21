import type { NextRequest, NextResponse } from 'next/server';
import { proxy, type CspOptions } from './proxy.js';

export type ProxyHandler = (request: NextRequest) => NextResponse | Promise<NextResponse>;

// An app that needs its own proxy step (the Auth0 SDK in cpfe, ADR-031) runs it before the CSP proxy, so proxy.ts in
// the app stays one line (ADR-008 item 8, ADR-011 item 1). The handler's own answer - a redirect, JSON, a rewrite -
// goes out as it is. A pass-through renders a page, so it gets the policy and keeps the handler's cookies and headers
// (a rolling session cookie and its Cache-Control). Request-header overrides of the handler are not carried over.
export function withCsp(
  handler: ProxyHandler,
  options: CspOptions = {},
): (request: NextRequest) => Promise<NextResponse> {
  return async function proxyWithCsp(request) {
    const handled = await handler(request);
    if (handled.headers.get('x-middleware-next') !== '1') {
      return handled;
    }

    const response = proxy(request, options);
    handled.headers.forEach((value, key) => {
      if (key === 'set-cookie' || key.startsWith('x-middleware-') || response.headers.has(key)) {
        return;
      }
      response.headers.set(key, value);
    });
    for (const cookie of handled.cookies.getAll()) {
      response.cookies.set(cookie);
    }
    return response;
  };
}
