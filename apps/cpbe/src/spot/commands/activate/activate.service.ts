import { Injectable } from '@nestjs/common';
import { CommandHandlerFor } from '@bf/command-bus';
import type { CommandHandler, Result } from '@bf/kernel';
import { SpotChange, withoutReason, type SpotVersion } from '../../application/spot-change.js';
import { ActivateSpot, type ActivateSpotRefusal } from './activate.command.js';

/** `spot.activate` (specs/spot-lifecycle, State machine). */
@Injectable()
@CommandHandlerFor(ActivateSpot)
export class ActivateSpotService implements CommandHandler<ActivateSpot> {
  constructor(private readonly change: SpotChange) {}

  execute(command: ActivateSpot): Promise<Result<SpotVersion, ActivateSpotRefusal>> {
    return this.change.apply<ActivateSpotRefusal>(command, 'activate', (spot) =>
      withoutReason(spot.activate()),
    );
  }
}
