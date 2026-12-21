import { Command, type CommandMetadata } from '@bf/kernel';
import type { SpotCommandInput } from '../../application/spot-change.js';

/** The administrator turns the request down with a reason, kept in the audit log only (PENDING_ACTIVATION -> INSTALLED). */
export class RejectSpotActivation extends Command implements SpotCommandInput {
  constructor(
    metadata: CommandMetadata,
    readonly spotId: string,
    readonly expectedVersion: number,
    readonly reason: string,
  ) {
    super(metadata);
  }
}
