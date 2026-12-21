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
import { ConfirmSpotPrinted } from './confirm-printed.command.js';

type Refusal = SpotAccessRefusal | SpotInvalidTransitionError;

/** `spot.confirmPrinted` (specs/spot-lifecycle, State machine). */
@Injectable()
@CommandHandlerFor(ConfirmSpotPrinted)
export class ConfirmSpotPrintedService implements CommandHandler<
  ConfirmSpotPrinted,
  SpotVersion,
  Refusal
> {
  constructor(private readonly change: SpotChange) {}

  execute(command: ConfirmSpotPrinted): Promise<Result<SpotVersion, Refusal>> {
    return this.change.apply<Refusal>(command, 'confirmPrinted', (spot, now) =>
      withoutReason(spot.confirmPrinted(now)),
    );
  }
}
