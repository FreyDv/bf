import { Injectable } from '@nestjs/common';
import { CommandHandlerFor } from '@bf/command-bus';
import type { CommandHandler, Result } from '@bf/kernel';
import { SpotChange, withoutReason, type SpotVersion } from '../../application/spot-change.js';
import { DeactivateSpot, type DeactivateSpotRefusal } from './deactivate.command.js';

/** `spot.deactivate` (specs/spot-lifecycle, State machine). */
@Injectable()
@CommandHandlerFor(DeactivateSpot)
export class DeactivateSpotService implements CommandHandler<DeactivateSpot> {
  constructor(private readonly change: SpotChange) {}

  execute(command: DeactivateSpot): Promise<Result<SpotVersion, DeactivateSpotRefusal>> {
    return this.change.apply<DeactivateSpotRefusal>(command, 'deactivate', (spot) =>
      withoutReason(spot.deactivate()),
    );
  }
}
