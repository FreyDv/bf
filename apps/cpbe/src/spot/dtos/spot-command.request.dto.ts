import { z } from 'zod';
import { WriteOffReason } from './spot-status.enum.js';

// The parts every request of `spot` shares (specs/spot-lifecycle, Interface contracts): ids are UUIDs, a version is a
// positive safe integer, text is trimmed before its limit is checked (the domain turns an empty text into null).
export const SpotIdField = z.uuid();
export const ExpectedVersionField = z.int().positive();

const text = (max: number) => z.string().trim().max(max).nullable();

/** `{ spotId, expectedVersion }`: the input of every command but `create`. */
export const SpotCommandRequest = z.strictObject({
  spotId: SpotIdField,
  expectedVersion: ExpectedVersionField,
});

export const SpotLocationRequest = z.strictObject({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  address: text(300),
});

/** The card is sent whole; a repeated photo is refused by the domain (INVALID_MEDIA), all other limits here. */
export const SpotContentRequest = z.strictObject({
  name: text(120),
  description: text(4000),
  findingInstructions: text(2000),
  photoIds: z.array(z.uuid()).max(10),
});

export const SpotLocationCommandRequest = SpotCommandRequest.extend({
  location: SpotLocationRequest,
});
export const SpotRejectionRequest = SpotCommandRequest.extend({
  reason: z.string().trim().min(1).max(1000),
});
export const SpotWriteOffRequest = SpotCommandRequest.extend({ reason: z.enum(WriteOffReason) });
