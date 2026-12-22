import { Injectable } from '@nestjs/common';
import { CommandHandlerFor } from '@bf/command-bus';
import type { CommandHandler, Result } from '@bf/kernel';
import { SpotChange, type SpotVersion } from '../../application/spot-change.js';
import {
  RejectSpotActivation,
  type RejectSpotActivationRefusal,
} from './reject-activation.command.js';

/** `spot.rejectActivation`: the aggregate refuses a blank reason (C3) and keeps it in ACTIVATION_REJECTED. */
@Injectable()
@CommandHandlerFor(RejectSpotActivation)
export class RejectSpotActivationService implements CommandHandler<RejectSpotActivation> {
  constructor(private readonly change: SpotChange) {}

  execute(
    command: RejectSpotActivation,
  ): Promise<Result<SpotVersion, RejectSpotActivationRefusal>> {
    return this.change.apply<RejectSpotActivationRefusal>(command, 'rejectActivation', (spot) =>
      spot.rejectActivation(command.reason),
    );
  }
}
