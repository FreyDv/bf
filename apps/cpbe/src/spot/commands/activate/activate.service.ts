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
import { ActivateSpot } from './activate.command.js';

type Refusal = SpotAccessRefusal | SpotInvalidTransitionError | SpotIncompleteContentError;

/** `spot.activate` (specs/spot-lifecycle, State machine). */
@Injectable()
@CommandHandlerFor(ActivateSpot)
export class ActivateSpotService implements CommandHandler<ActivateSpot, SpotVersion, Refusal> {
  constructor(private readonly change: SpotChange) {}

  execute(command: ActivateSpot): Promise<Result<SpotVersion, Refusal>> {
    return this.change.apply<Refusal>(command, 'activate', (spot) =>
      withoutReason(spot.activate()),
    );
  }
}
