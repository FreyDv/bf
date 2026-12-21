import { Injectable } from '@nestjs/common';
import { CommandHandlerFor } from '@bf/command-bus';
import { err, type CommandHandler, type Result } from '@bf/kernel';
import { SpotChange, type SpotVersion } from '../../application/spot-change.js';
import { SpotInvalidReasonError } from '../../domain/spot.errors.js';
import {
  RejectSpotActivation,
  type RejectSpotActivationRefusal,
} from './reject-activation.command.js';

/** `spot.rejectActivation`: a blank reason is INVALID_REASON (C3); the reason goes to the audit log, not the event. */
@Injectable()
@CommandHandlerFor(RejectSpotActivation)
export class RejectSpotActivationService implements CommandHandler<RejectSpotActivation> {
  constructor(private readonly change: SpotChange) {}

  execute(
    command: RejectSpotActivation,
  ): Promise<Result<SpotVersion, RejectSpotActivationRefusal>> {
    return this.change.apply<RejectSpotActivationRefusal>(command, 'rejectActivation', (spot) => {
      const reason = command.reason.trim();
      if (reason === '') return err(new SpotInvalidReasonError());
      return spot.rejectActivation().map(() => reason);
    });
  }
}
