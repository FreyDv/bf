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
import { DeactivateSpot } from './deactivate.command.js';

type Refusal = SpotAccessRefusal | SpotInvalidTransitionError;

/** `spot.deactivate` (specs/spot-lifecycle, State machine). */
@Injectable()
@CommandHandlerFor(DeactivateSpot)
export class DeactivateSpotService implements CommandHandler<DeactivateSpot, SpotVersion, Refusal> {
  constructor(private readonly change: SpotChange) {}

  execute(command: DeactivateSpot): Promise<Result<SpotVersion, Refusal>> {
    return this.change.apply<Refusal>(command, 'deactivate', (spot) =>
      withoutReason(spot.deactivate()),
    );
  }
}
