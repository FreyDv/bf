import { z } from 'zod';

const USER_AGENT_MAX = 512;

// The body of POST /api/auth0/login (specs/customer-access, Interface contracts). A longer User-Agent is cut, not
// refused: a browser string must not stop a login.
export const RecordLoginRequest = z
  .object({
    eventId: z.uuid(),
    auth0UserId: z.string().min(1).max(255),
    email: z.string().min(1).max(254).trim().pipe(z.email()),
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
