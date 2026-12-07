import { z } from 'zod';

// Auth0 checks the format; here only trimmed, 1..254 characters, no whitespace - the domain rule refuses the rest with
// CUSTOMER.EMAIL_INVALID, a 422 whose text the Action shows (owner 2026-12-07).
const Auth0Email = z.string().trim().min(1).max(254).regex(/^\S+$/u, 'must not contain whitespace');

const USER_AGENT_MAX = 512;

// The body of POST /api/auth0/login (specs/customer-access, Interface contracts). A longer User-Agent is cut, not
// refused: a browser string must not stop a login.
export const RecordLoginRequest = z
  .object({
    eventId: z.uuid(),
    auth0UserId: z.string().min(1).max(255),
    email: Auth0Email,
    emailVerified: z.boolean(),
    connection: z.string().min(1).max(128),
    ip: z.union([z.ipv4(), z.ipv6()]).nullable(),
    userAgent: z
      .string()
      .transform((value) => value.slice(0, USER_AGENT_MAX))
      .nullable(),
    occurredAt: z.iso.datetime({ offset: true }),
  })
  .strict();
