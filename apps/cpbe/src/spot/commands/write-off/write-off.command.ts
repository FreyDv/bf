import { Command, type CommandMetadata } from '@bf/kernel';
import type {
  SpotAccessRefusal,
  SpotCommandInput,
  SpotVersion,
} from '../../application/spot-change.js';
import type { WriteOffReason } from '../../domain/spot.types.js';
import type { SpotInvalidTransitionError } from '../../domain/spot.errors.js';

export type WriteOffSpotRefusal = SpotAccessRefusal | SpotInvalidTransitionError;

/** The plate is gone - stolen, destroyed or lost: straight to the archive, an open installation closes (E7, E8). */
export class WriteOffSpot
  extends Command<SpotVersion, WriteOffSpotRefusal>
  implements SpotCommandInput
{
  constructor(
    metadata: CommandMetadata,
    readonly spotId: string,
    readonly expectedVersion: number,
    readonly reason: WriteOffReason,
  ) {
    super(metadata);
  }
}
