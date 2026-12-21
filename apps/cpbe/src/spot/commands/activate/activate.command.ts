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

export type ActivateSpotRefusal =
  SpotAccessRefusal | SpotInvalidTransitionError | SpotIncompleteContentError;

/** The administrator approves the request: the card opens to visitors (PENDING_ACTIVATION -> ACTIVE). */
export class ActivateSpot
  extends Command<SpotVersion, ActivateSpotRefusal>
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
