import { z } from 'zod';
import { SpotIdField } from '../../dtos/spot-command.request.dto.js';

/** The input of `spot.generateQr` (QRY-10). */
export const GenerateSpotQrRequest = z.strictObject({
  spotId: SpotIdField,
  format: z.enum(['svg', 'png']),
});
export type GenerateSpotQrRequest = z.infer<typeof GenerateSpotQrRequest>;
