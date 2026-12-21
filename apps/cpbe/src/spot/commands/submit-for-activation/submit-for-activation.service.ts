import { Injectable } from '@nestjs/common';
import { CommandHandlerFor } from '@bf/command-bus';
import type { CommandHandler, Result } from '@bf/kernel';
import { SpotChange, withoutReason, type SpotVersion } from '../../application/spot-change.js';
import {
  SubmitSpotForActivation,
  type SubmitSpotForActivationRefusal,
} from './submit-for-activation.command.js';

/** `spot.submitForActivation` (specs/spot-lifecycle, State machine). */
@Injectable()
@CommandHandlerFor(SubmitSpotForActivation)
export class SubmitSpotForActivationService implements CommandHandler<SubmitSpotForActivation> {
  constructor(private readonly change: SpotChange) {}

  execute(
    command: SubmitSpotForActivation,
  ): Promise<Result<SpotVersion, SubmitSpotForActivationRefusal>> {
    return this.change.apply<SubmitSpotForActivationRefusal>(
      command,
      'submitForActivation',
      (spot) => withoutReason(spot.submitForActivation()),
    );
  }
}
