import type { z } from 'zod';
import { SpotLocationCommandRequest } from '../../dtos/spot-command.request.dto.js';

/** The input of this procedure (QRY-10). */
export const ReinstallSpotRequest = SpotLocationCommandRequest;
export type ReinstallSpotRequest = z.infer<typeof ReinstallSpotRequest>;
