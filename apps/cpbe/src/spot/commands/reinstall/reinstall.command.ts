import { Command, type CommandMetadata } from '@bf/kernel';
import type { SpotCommandInput } from '../../application/spot-change.js';
import type { SpotLocationProps } from '../../domain/value-objects/spot-location.value-object.js';

/** A removed plate on a new place, or the same one again: a new installation with an empty card (REMOVED -> INSTALLED). */
export class ReinstallSpot extends Command implements SpotCommandInput {
  constructor(
    metadata: CommandMetadata,
    readonly spotId: string,
    readonly expectedVersion: number,
    readonly location: SpotLocationProps,
  ) {
    super(metadata);
  }
}
