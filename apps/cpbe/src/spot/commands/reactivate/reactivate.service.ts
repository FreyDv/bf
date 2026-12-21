import { Injectable } from '@nestjs/common';
import { CommandHandlerFor } from '@bf/command-bus';
import type { CommandHandler, Result } from '@bf/kernel';
import {
  SpotChange,
  withoutReason,
  type SpotAccessRefusal,
  type SpotVersion,
} from '../../application/spot-change.js';
import type {
  SpotIncompleteContentError,
  SpotInvalidTransitionError,
} from '../../domain/spot.errors.js';
import { ReactivateSpot } from './reactivate.command.js';

type Refusal = SpotAccessRefusal | SpotInvalidTransitionError | SpotIncompleteContentError;

/** `spot.reactivate` (specs/spot-lifecycle, State machine). */
@Injectable()
@CommandHandlerFor(ReactivateSpot)
export class ReactivateSpotService implements CommandHandler<ReactivateSpot, SpotVersion, Refusal> {
  constructor(private readonly change: SpotChange) {}

  execute(command: ReactivateSpot): Promise<Result<SpotVersion, Refusal>> {
    return this.change.apply<Refusal>(command, 'reactivate', (spot) =>
      withoutReason(spot.reactivate()),
    );
  }
}
