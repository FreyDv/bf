import { Command, type CommandMetadata } from '@bf/kernel';
import type { SpotCommandInput } from '../../application/spot-change.js';

/** The owner asks the administrator to open a complete card (INSTALLED -> PENDING_ACTIVATION). */
export class SubmitSpotForActivation extends Command implements SpotCommandInput {
  constructor(
    metadata: CommandMetadata,
    readonly spotId: string,
    readonly expectedVersion: number,
  ) {
    super(metadata);
  }
}
