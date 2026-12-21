import { Command, type CommandMetadata } from '@bf/kernel';
import type {
  SpotAccessRefusal,
  SpotCommandInput,
  SpotVersion,
} from '../../application/spot-change.js';
import type { SpotInvalidTransitionError } from '../../domain/spot.errors.js';

export type ArchiveSpotRefusal = SpotAccessRefusal | SpotInvalidTransitionError;

/** The ordinary end of service, for good (DRAFT, PRINTED, REMOVED -> ARCHIVED). */
export class ArchiveSpot
  extends Command<SpotVersion, ArchiveSpotRefusal>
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
