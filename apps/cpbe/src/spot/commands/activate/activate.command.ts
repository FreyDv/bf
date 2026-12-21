import { Command, type CommandMetadata } from '@bf/kernel';
import type { SpotCommandInput } from '../../application/spot-change.js';

/** The administrator approves the request: the card opens to visitors (PENDING_ACTIVATION -> ACTIVE). */
export class ActivateSpot extends Command implements SpotCommandInput {
  constructor(
    metadata: CommandMetadata,
    readonly spotId: string,
    readonly expectedVersion: number,
  ) {
    super(metadata);
  }
}
