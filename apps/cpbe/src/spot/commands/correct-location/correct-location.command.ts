import { Command, type CommandMetadata } from '@bf/kernel';
import type {
  SpotAccessRefusal,
  SpotCommandInput,
  SpotVersion,
} from '../../application/spot-change.js';
import type { SpotLocationProps } from '../../domain/value-objects/spot-location.value-object.js';
import type {
  SpotInvalidLocationError,
  SpotInvalidTransitionError,
} from '../../domain/spot.errors.js';

export type CorrectSpotLocationRefusal =
  SpotAccessRefusal | SpotInvalidLocationError | SpotInvalidTransitionError;

/** A mistake in the coordinates of the same installation; in PENDING_ACTIVATION it withdraws the request. */
export class CorrectSpotLocation
  extends Command<SpotVersion, CorrectSpotLocationRefusal>
  implements SpotCommandInput
{
  constructor(
    metadata: CommandMetadata,
    readonly spotId: string,
    readonly expectedVersion: number,
    readonly location: SpotLocationProps,
  ) {
    super(metadata);
  }
}
