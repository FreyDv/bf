import type { z } from 'zod';
import { SpotCommandRequest } from '../../dtos/spot-command.request.dto.js';

/** The input of this procedure (QRY-10). */
export const RemoveSpotRequest = SpotCommandRequest;
export type RemoveSpotRequest = z.infer<typeof RemoveSpotRequest>;
