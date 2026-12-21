import { Command, type CommandMetadata } from '@bf/kernel';
import type {
  SpotAccessRefusal,
  SpotCommandInput,
  SpotVersion,
} from '../../application/spot-change.js';
import type { SpotInvalidTransitionError } from '../../domain/spot.errors.js';

export type RemoveSpotRefusal = SpotAccessRefusal | SpotInvalidTransitionError;

/** The plate is taken off its place: the installation closes and the QR closes at once (on site -> REMOVED). */
export class RemoveSpot
  extends Command<SpotVersion, RemoveSpotRefusal>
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
