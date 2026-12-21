import { Command, type CommandMetadata } from '@bf/kernel';
import type { SpotCommandInput } from '../../application/spot-change.js';
import type { SpotLocationProps } from '../../domain/value-objects/spot-location.value-object.js';

/** The first installation of a received plate (PRINTED -> INSTALLED), with an empty card. */
export class InstallSpot extends Command implements SpotCommandInput {
  constructor(
    metadata: CommandMetadata,
    readonly spotId: string,
    readonly expectedVersion: number,
    readonly location: SpotLocationProps,
  ) {
    super(metadata);
  }
}
