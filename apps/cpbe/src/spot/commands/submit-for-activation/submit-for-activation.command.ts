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

export type SubmitSpotForActivationRefusal =
  SpotAccessRefusal | SpotInvalidTransitionError | SpotIncompleteContentError;

/** The owner asks the administrator to open a complete card (INSTALLED -> PENDING_ACTIVATION). */
export class SubmitSpotForActivation
  extends Command<SpotVersion, SubmitSpotForActivationRefusal>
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
