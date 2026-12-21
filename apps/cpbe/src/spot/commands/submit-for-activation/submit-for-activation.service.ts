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
import { SubmitSpotForActivation } from './submit-for-activation.command.js';

type Refusal = SpotAccessRefusal | SpotInvalidTransitionError | SpotIncompleteContentError;

/** `spot.submitForActivation` (specs/spot-lifecycle, State machine). */
@Injectable()
@CommandHandlerFor(SubmitSpotForActivation)
export class SubmitSpotForActivationService implements CommandHandler<
  SubmitSpotForActivation,
  SpotVersion,
  Refusal
> {
  constructor(private readonly change: SpotChange) {}

  execute(command: SubmitSpotForActivation): Promise<Result<SpotVersion, Refusal>> {
    return this.change.apply<Refusal>(command, 'submitForActivation', (spot) =>
      withoutReason(spot.submitForActivation()),
    );
  }
}
