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

export type InstallSpotRefusal =
  SpotAccessRefusal | SpotInvalidLocationError | SpotInvalidTransitionError;

/** The first installation of a received plate (PRINTED -> INSTALLED), with an empty card. */
export class InstallSpot
  extends Command<SpotVersion, InstallSpotRefusal>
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
