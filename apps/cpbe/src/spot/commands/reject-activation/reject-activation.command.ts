import { Command, type CommandMetadata } from '@bf/kernel';
import type {
  SpotAccessRefusal,
  SpotCommandInput,
  SpotVersion,
} from '../../application/spot-change.js';
import type {
  SpotInvalidReasonError,
  SpotInvalidTransitionError,
} from '../../domain/spot.errors.js';

export type RejectSpotActivationRefusal =
  SpotAccessRefusal | SpotInvalidReasonError | SpotInvalidTransitionError;

/** The administrator turns the request down with a reason, kept in ACTIVATION_REJECTED (PENDING_ACTIVATION -> INSTALLED). */
export class RejectSpotActivation
  extends Command<SpotVersion, RejectSpotActivationRefusal>
  implements SpotCommandInput
{
  constructor(
    metadata: CommandMetadata,
    readonly spotId: string,
    readonly expectedVersion: number,
    readonly reason: string,
  ) {
    super(metadata);
  }
}
