import { z } from 'zod';
import { SpotIdField } from '../../dtos/spot-command.request.dto.js';

/** The input of `spot.get` (QRY-10). */
export const GetSpotRequest = z.strictObject({ spotId: SpotIdField });
export type GetSpotRequest = z.infer<typeof GetSpotRequest>;
