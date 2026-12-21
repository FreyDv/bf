import { Command, type CommandMetadata } from '@bf/kernel';
import type { SpotForbiddenError, SpotRequestConflictError } from '../../domain/spot.errors.js';

/** The plate a creation returns; a repeated request gets the same id and the first version. */
export interface CreatedSpot {
  readonly spotId: string;
  readonly version: number;
}

export type CreateSpotRefusal = SpotForbiddenError | SpotRequestConflictError;

/** Issue a plate for an owner the administrator names; `requestId` makes a repeated call return the same plate (A2). */
export class CreateSpot extends Command<CreatedSpot, CreateSpotRefusal> {
  constructor(
    metadata: CommandMetadata,
    readonly ownerId: string,
    readonly requestId: string,
  ) {
    super(metadata);
  }
}
