import { z } from 'zod';
import { SpotStatus } from './spot-status.enum.js';

const Location = z.object({
  latitude: z.number(),
  longitude: z.number(),
  address: z.string().nullable(),
});

/** `spot.get`: the operator's view of one plate; dates are ISO UTC, no open installation gives two nulls. */
export const SpotDetailsResponse = z.object({
  spotId: z.uuid(),
  ownerId: z.uuid(),
  status: z.enum(SpotStatus),
  version: z.int().positive(),
  printedAt: z.iso.datetime().nullable(),
  installation: z
    .object({ installationId: z.uuid(), location: Location, installedAt: z.iso.datetime() })
    .nullable(),
  content: z
    .object({
      name: z.string().nullable(),
      description: z.string().nullable(),
      findingInstructions: z.string().nullable(),
      photoIds: z.array(z.uuid()),
    })
    .nullable(),
});

/** `spot.view`: the visitor's card, without owner, status or version; anything not visible is `{ available: false }`. */
export const SpotViewResponse = z.discriminatedUnion('available', [
  z.object({ available: z.literal(false) }),
  z.object({
    available: z.literal(true),
    name: z.string().nullable(),
    description: z.string(),
    findingInstructions: z.string(),
    location: Location,
    photos: z.array(z.url()),
  }),
]);
