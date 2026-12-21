import { Injectable } from '@nestjs/common';
import { CommandHandlerFor } from '@bf/command-bus';
import type { CommandHandler, Result } from '@bf/kernel';
import { SpotChange, withoutReason, type SpotVersion } from '../../application/spot-change.js';
import { ReactivateSpot, type ReactivateSpotRefusal } from './reactivate.command.js';

/** `spot.reactivate` (specs/spot-lifecycle, State machine). */
@Injectable()
@CommandHandlerFor(ReactivateSpot)
export class ReactivateSpotService implements CommandHandler<ReactivateSpot> {
  constructor(private readonly change: SpotChange) {}

  execute(command: ReactivateSpot): Promise<Result<SpotVersion, ReactivateSpotRefusal>> {
    return this.change.apply<ReactivateSpotRefusal>(command, 'reactivate', (spot) =>
      withoutReason(spot.reactivate()),
    );
  }
}
