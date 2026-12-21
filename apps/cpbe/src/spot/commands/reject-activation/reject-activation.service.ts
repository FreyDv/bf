import { Injectable } from '@nestjs/common';
import { CommandHandlerFor } from '@bf/command-bus';
import { err, type CommandHandler, type Result } from '@bf/kernel';
import {
  SpotChange,
  type SpotAccessRefusal,
  type SpotVersion,
} from '../../application/spot-change.js';
import {
  SpotInvalidReasonError,
  type SpotInvalidTransitionError,
} from '../../domain/spot.errors.js';
import { RejectSpotActivation } from './reject-activation.command.js';

type Refusal = SpotAccessRefusal | SpotInvalidReasonError | SpotInvalidTransitionError;

/** `spot.rejectActivation`: a blank reason is INVALID_REASON (C3); the reason goes to the audit log, not the event. */
@Injectable()
@CommandHandlerFor(RejectSpotActivation)
export class RejectSpotActivationService implements CommandHandler<
  RejectSpotActivation,
  SpotVersion,
  Refusal
> {
  constructor(private readonly change: SpotChange) {}

  execute(command: RejectSpotActivation): Promise<Result<SpotVersion, Refusal>> {
    return this.change.apply<Refusal>(command, 'rejectActivation', (spot) => {
      const reason = command.reason.trim();
      if (reason === '') return err(new SpotInvalidReasonError());
      return spot.rejectActivation().map(() => reason);
    });
  }
}
