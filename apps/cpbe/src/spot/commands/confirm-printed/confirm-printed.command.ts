import { Command, type CommandMetadata } from '@bf/kernel';
import type {
  SpotAccessRefusal,
  SpotCommandInput,
  SpotVersion,
} from '../../application/spot-change.js';
import type { SpotInvalidTransitionError } from '../../domain/spot.errors.js';

export type ConfirmSpotPrintedRefusal = SpotAccessRefusal | SpotInvalidTransitionError;

/** The finished plate is in hand (DRAFT -> PRINTED); generating a QR does not confirm it. */
export class ConfirmSpotPrinted
  extends Command<SpotVersion, ConfirmSpotPrintedRefusal>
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
