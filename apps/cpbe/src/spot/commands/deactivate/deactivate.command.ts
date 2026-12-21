import { Command, type CommandMetadata } from '@bf/kernel';
import type {
  SpotAccessRefusal,
  SpotCommandInput,
  SpotVersion,
} from '../../application/spot-change.js';
import type { SpotInvalidTransitionError } from '../../domain/spot.errors.js';

export type DeactivateSpotRefusal = SpotAccessRefusal | SpotInvalidTransitionError;

/** A pause: the card closes, the installation stays (ACTIVE -> INACTIVE). */
export class DeactivateSpot
  extends Command<SpotVersion, DeactivateSpotRefusal>
  implements SpotCommandInput
{
  constructor(
    metadata: CommandMetadata,
    readonly spotId: string,
    readonly expectedVersion: number,
  ) {
    super(metadata);
  }
}
