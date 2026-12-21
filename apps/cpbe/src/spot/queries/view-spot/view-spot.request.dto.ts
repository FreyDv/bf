import { z } from 'zod';
import { SpotIdField } from '../../dtos/spot-command.request.dto.js';

/** The input of `spot.view` (QRY-10). */
export const ViewSpotRequest = z.strictObject({ spotId: SpotIdField });
export type ViewSpotRequest = z.infer<typeof ViewSpotRequest>;
