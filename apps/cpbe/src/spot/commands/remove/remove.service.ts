import { Injectable } from '@nestjs/common';
import { CommandHandlerFor } from '@bf/command-bus';
import type { CommandHandler, Result } from '@bf/kernel';
import { SpotChange, withoutReason, type SpotVersion } from '../../application/spot-change.js';
import { RemoveSpot, type RemoveSpotRefusal } from './remove.command.js';

/** `spot.remove` (specs/spot-lifecycle, State machine). */
@Injectable()
@CommandHandlerFor(RemoveSpot)
export class RemoveSpotService implements CommandHandler<RemoveSpot> {
  constructor(private readonly change: SpotChange) {}

  execute(command: RemoveSpot): Promise<Result<SpotVersion, RemoveSpotRefusal>> {
    return this.change.apply<RemoveSpotRefusal>(command, 'remove', (spot, now) =>
      withoutReason(spot.remove(now)),
    );
  }
}
