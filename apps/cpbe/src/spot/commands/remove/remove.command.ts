import { Command, type CommandMetadata } from '@bf/kernel';
import type { SpotCommandInput } from '../../application/spot-change.js';

/** The plate is taken off its place: the installation closes and the QR closes at once (on site -> REMOVED). */
export class RemoveSpot extends Command implements SpotCommandInput {
  constructor(
    metadata: CommandMetadata,
    readonly spotId: string,
    readonly expectedVersion: number,
  ) {
    super(metadata);
  }
}
