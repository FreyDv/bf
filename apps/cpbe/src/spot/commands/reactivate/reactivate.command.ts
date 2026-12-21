import { Command, type CommandMetadata } from '@bf/kernel';
import type {
  SpotAccessRefusal,
  SpotCommandInput,
  SpotVersion,
} from '../../application/spot-change.js';
import type {
  SpotInvalidTransitionError,
  SpotIncompleteContentError,
} from '../../domain/spot.errors.js';

export type ReactivateSpotRefusal =
  SpotAccessRefusal | SpotInvalidTransitionError | SpotIncompleteContentError;

/** The administrator ends a pause without a new request, if the card is complete (INACTIVE -> ACTIVE). */
export class ReactivateSpot
  extends Command<SpotVersion, ReactivateSpotRefusal>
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
