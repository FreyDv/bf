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

export type ReinstallSpotRefusal =
  SpotAccessRefusal | SpotInvalidLocationError | SpotInvalidTransitionError;

/** A removed plate on a new place, or the same one again: a new installation with an empty card (REMOVED -> INSTALLED). */
export class ReinstallSpot
  extends Command<SpotVersion, ReinstallSpotRefusal>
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
