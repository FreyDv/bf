import { z } from 'zod';
import { SpotIdField } from '../../dtos/spot-command.request.dto.js';

/** The input of `spot.photoUpload` (QRY-10): JPEG, PNG or WebP up to 10 MB, re-encoded by cpfe beforehand. */
export const RequestSpotPhotoUploadRequest = z.strictObject({
  spotId: SpotIdField,
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  size: z
    .int()
    .positive()
    .max(10 * 1024 * 1024),
});
export type RequestSpotPhotoUploadRequest = z.infer<typeof RequestSpotPhotoUploadRequest>;
