import { z } from 'zod';

// The body of POST /api/auth0/registration (specs/customer-access, Interface contracts).
export const CompleteRegistrationRequest = z
  .object({
    eventId: z.uuid(),
    auth0UserId: z.string().min(1).max(255),
    email: z.string().min(1).max(254).trim().pipe(z.email()),
    connection: z.string().min(1).max(128),
    occurredAt: z.iso.datetime({ offset: true }),
  })
  .strict();
