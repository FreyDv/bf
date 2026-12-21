import { z } from 'zod';

// What a command answers (APP-7): the new version, and the id of a created plate; never the card.
export const SpotVersionResponse = z.object({ version: z.int().positive() });
export const SpotCreatedResponse = z.object({ spotId: z.uuid(), version: z.int().positive() });
