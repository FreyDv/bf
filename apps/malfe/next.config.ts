import type { NextConfig } from 'next';

// Content-Security-Policy is built per request in proxy.ts (nonce, ADR-011), not here. Nothing else is sent
// from this file: HSTS, nosniff, Referrer-Policy and X-Frame-Options come from the ingress (ADR-027 items 10, 11).
const config: NextConfig = {
  output: 'standalone',
};

export default config;
