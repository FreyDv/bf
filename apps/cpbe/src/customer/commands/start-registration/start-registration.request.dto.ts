import { z } from 'zod';

// The body of POST /api/auth0/pre-registration (specs/customer-access, Interface contracts). The email is trimmed
// before the format check, so `A@X.io ` reaches the domain and is refused or accepted there, not here.
export const StartRegistrationRequest = z
  .object({
    eventId: z.uuid(),
    email: z.string().min(1).max(254).trim().pipe(z.email()),
    connection: z.string().min(1).max(128),
    ip: z.union([z.ipv4(), z.ipv6()]).nullable(),
    userAgent: z.string().nullable(),
  })
  .strict();
