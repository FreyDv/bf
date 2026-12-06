import type { NextConfig } from 'next';

// Content-Security-Policy is built per request by the proxy of @bf/next-csp (nonce, ADR-011), not here. Nothing else
// is sent from the config: HSTS, nosniff, Referrer-Policy and X-Frame-Options come from the ingress (ADR-027 items 10,
// 11). An app spreads this object into its next.config.ts and adds only what is its own.
export const baseConfig: NextConfig = {
  output: 'standalone',
};
