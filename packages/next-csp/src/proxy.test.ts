import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

// The module reads NODE_ENV once, when it loads, so each test loads it under the environment it wants.
async function policyUnder(nodeEnv: string) {
  vi.stubEnv('NODE_ENV', nodeEnv);
  vi.resetModules();
  const { proxy } = await import('./proxy.js');
  const response = proxy(new NextRequest('http://localhost/'));
  return {
    sent: response.headers.get('content-security-policy') ?? '',
    // NextResponse.next() carries the overridden request headers to the renderer under this prefix.
    rendered: response.headers.get('x-middleware-request-content-security-policy') ?? '',
  };
}

const nonceOf = (policy: string) => /'nonce-([A-Za-z0-9+/=]+)'/.exec(policy)?.[1];

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('proxy', () => {
  it('sends the browser the same policy, with the same nonce, that the renderer reads', async () => {
    const { sent, rendered } = await policyUnder('production');

    expect(nonceOf(sent)).toBeTruthy();
    expect(rendered).toBe(sent);
  });

  it('builds a new nonce for every request', async () => {
    const first = await policyUnder('production');
    const second = await policyUnder('production');

    expect(nonceOf(first.sent)).not.toBe(nonceOf(second.sent));
  });

  it('sends the production policy without eval and with the https upgrade', async () => {
    const { sent } = await policyUnder('production');
    const nonce = nonceOf(sent) ?? '';

    expect(sent).toBe(
      [
        "default-src 'self'",
        `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self'",
        "font-src 'self'",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
        'upgrade-insecure-requests',
      ].join('; '),
    );
  });

  it('allows eval and drops the https upgrade outside production, for next dev', async () => {
    const { sent } = await policyUnder('development');
    const nonce = nonceOf(sent) ?? '';

    expect(sent).toContain(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval'`);
    expect(sent).not.toContain('upgrade-insecure-requests');
  });

  it('adds the origins an app names to img-src and refuses anything but an https origin', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.resetModules();
    const { proxy } = await import('./proxy.js');
    const request = new NextRequest('http://localhost/');
    const sent = (origins: string[]) =>
      proxy(request, { imgSrc: origins }).headers.get('content-security-policy') ?? '';

    expect(sent(['https://tor1.digitaloceanspaces.com'])).toContain(
      "img-src 'self' https://tor1.digitaloceanspaces.com;",
    );
    for (const bad of ['http://x.io', 'https://x.io/bucket', "https://x.io 'unsafe-inline'"]) {
      expect(() => sent([bad])).toThrow(/not an https origin/);
    }
  });
});
