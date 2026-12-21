import type { z } from 'zod';
import { SpotWriteOffRequest } from '../../dtos/spot-command.request.dto.js';

/** The input of this procedure (QRY-10). */
export const WriteOffSpotRequest = SpotWriteOffRequest;
export type WriteOffSpotRequest = z.infer<typeof WriteOffSpotRequest>;
