import { z } from 'zod';

/** `spot.generateQr`: the image of the printed address. */
export const SpotQrResponse = z.object({
  mimeType: z.enum(['image/svg+xml', 'image/png']),
  base64: z.base64(),
});

/** `spot.photoUpload`: where the browser puts one photo, for 5 minutes, with the announced type and size. */
export const SpotPhotoUploadResponse = z.object({ photoId: z.uuid(), uploadUrl: z.url() });
