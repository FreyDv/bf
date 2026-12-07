import { z } from 'zod';

// Auth0 checks the format; here only trimmed, 1..254 characters, no whitespace - the domain rule refuses the rest with
// CUSTOMER.EMAIL_INVALID, a 422 whose text the Action shows (owner 2026-12-07).
const Auth0Email = z.string().trim().min(1).max(254).regex(/^\S+$/u, 'must not contain whitespace');

// The body of POST /api/auth0/pre-registration (specs/customer-access, Interface contracts).
export const StartRegistrationRequest = z
  .object({
    eventId: z.uuid(),
    email: Auth0Email,
    connection: z.string().min(1).max(128),
    ip: z.union([z.ipv4(), z.ipv6()]).nullable(),
    userAgent: z.string().nullable(),
  })
  .strict();
