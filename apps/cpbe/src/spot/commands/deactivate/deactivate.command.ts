import { Command, type CommandMetadata } from '@bf/kernel';
import type { SpotCommandInput } from '../../application/spot-change.js';

/** A pause: the card closes, the installation stays (ACTIVE -> INACTIVE). */
export class DeactivateSpot extends Command implements SpotCommandInput {
  constructor(
    metadata: CommandMetadata,
    readonly spotId: string,
    readonly expectedVersion: number,
  ) {
    super(metadata);
  }
}
