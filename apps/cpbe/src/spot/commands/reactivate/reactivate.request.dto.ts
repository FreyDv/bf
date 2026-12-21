import type { z } from 'zod';
import { SpotCommandRequest } from '../../dtos/spot-command.request.dto.js';

/** The input of this procedure (QRY-10). */
export const ReactivateSpotRequest = SpotCommandRequest;
export type ReactivateSpotRequest = z.infer<typeof ReactivateSpotRequest>;
