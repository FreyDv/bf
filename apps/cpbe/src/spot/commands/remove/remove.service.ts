import { Injectable } from '@nestjs/common';
import { CommandHandlerFor } from '@bf/command-bus';
import type { CommandHandler, Result } from '@bf/kernel';
import {
  SpotChange,
  withoutReason,
  type SpotAccessRefusal,
  type SpotVersion,
} from '../../application/spot-change.js';
import type { SpotInvalidTransitionError } from '../../domain/spot.errors.js';
import { RemoveSpot } from './remove.command.js';

type Refusal = SpotAccessRefusal | SpotInvalidTransitionError;

/** `spot.remove` (specs/spot-lifecycle, State machine). */
@Injectable()
@CommandHandlerFor(RemoveSpot)
export class RemoveSpotService implements CommandHandler<RemoveSpot, SpotVersion, Refusal> {
  constructor(private readonly change: SpotChange) {}

  execute(command: RemoveSpot): Promise<Result<SpotVersion, Refusal>> {
    return this.change.apply<Refusal>(command, 'remove', (spot, now) =>
      withoutReason(spot.remove(now)),
    );
  }
}
