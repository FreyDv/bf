import type { z } from 'zod';
import { SpotCommandRequest } from '../../dtos/spot-command.request.dto.js';

/** The input of this procedure (QRY-10). */
export const DeactivateSpotRequest = SpotCommandRequest;
export type DeactivateSpotRequest = z.infer<typeof DeactivateSpotRequest>;
