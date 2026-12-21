import type { z } from 'zod';
import { SpotRejectionRequest } from '../../dtos/spot-command.request.dto.js';

/** The input of this procedure (QRY-10). */
export const RejectSpotActivationRequest = SpotRejectionRequest;
export type RejectSpotActivationRequest = z.infer<typeof RejectSpotActivationRequest>;
