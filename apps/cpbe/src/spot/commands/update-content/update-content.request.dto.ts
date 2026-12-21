import { z } from 'zod';
import { SpotCommandRequest, SpotContentRequest } from '../../dtos/spot-command.request.dto.js';

/** The input of `spot.updateContent` (QRY-10): the whole card. */
export const UpdateSpotContentRequest = SpotCommandRequest.extend({ content: SpotContentRequest });
export type UpdateSpotContentRequest = z.infer<typeof UpdateSpotContentRequest>;
