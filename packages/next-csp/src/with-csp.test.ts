import { describe, expect, it } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { withCsp } from './with-csp.js';

const request = () => new NextRequest('http://localhost/page');

describe('withCsp', () => {
  it('returns the handler answer unchanged when the handler answers itself', async () => {
    const redirect = NextResponse.redirect('https://tenant.example/authorize');
    const response = await withCsp(() => redirect)(request());

    expect(response).toBe(redirect);
    expect(response.headers.get('content-security-policy')).toBeNull();
  });

  it('sets the policy on a pass-through and keeps the handler cookies and headers', async () => {
    const response = await withCsp(() => {
      const next = NextResponse.next();
      next.cookies.set('__session', 'value', { httpOnly: true, path: '/' });
      next.headers.set('Cache-Control', 'private, no-store');
      return next;
    })(request());

    const policy = response.headers.get('content-security-policy') ?? '';
    expect(policy).toContain("'nonce-");
    expect(response.headers.get('x-middleware-request-content-security-policy')).toBe(policy);
    expect(response.cookies.get('__session')?.value).toBe('value');
    expect(response.cookies.get('__session')?.httpOnly).toBe(true);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it('keeps the policy when the handler sets its own Content-Security-Policy', async () => {
    const response = await withCsp(() => {
      const next = NextResponse.next();
      next.headers.set('Content-Security-Policy', 'default-src *');
      return next;
    })(request());

    expect(response.headers.get('content-security-policy')).toContain("'nonce-");
  });

  it('awaits an async handler', async () => {
    const response = await withCsp(async () => Promise.resolve(NextResponse.next()))(request());

    expect(response.headers.get('content-security-policy')).toContain("'nonce-");
  });
});
