import { z } from 'zod';
import { SpotStatus } from './spot-status.enum.js';

/** `spot.search` (QRY-26): a page of plates; `total` only when the request asked for it. */
export const SpotSearchResponse = z.object({
  items: z.array(
    z.object({
      spotId: z.uuid(),
      status: z.enum(SpotStatus),
      version: z.int().positive(),
      ownerId: z.uuid(),
      name: z.string().nullable(),
    }),
  ),
  total: z.int().nonnegative().optional(),
});
