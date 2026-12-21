import { z } from 'zod';

/** The input of `spot.create` (QRY-10): the owner the administrator picks and the client's key of this intent. */
export const CreateSpotRequest = z.strictObject({ ownerId: z.uuid(), requestId: z.uuid() });
export type CreateSpotRequest = z.infer<typeof CreateSpotRequest>;
