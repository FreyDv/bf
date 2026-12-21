import { Command, type CommandMetadata } from '@bf/kernel';
import type { SpotCommandInput } from '../../application/spot-change.js';
import type { WriteOffReason } from '../../domain/spot.types.js';

/** The plate is gone - stolen, destroyed or lost: straight to the archive, an open installation closes (E7, E8). */
export class WriteOffSpot extends Command implements SpotCommandInput {
  constructor(
    metadata: CommandMetadata,
    readonly spotId: string,
    readonly expectedVersion: number,
    readonly reason: WriteOffReason,
  ) {
    super(metadata);
  }
}
