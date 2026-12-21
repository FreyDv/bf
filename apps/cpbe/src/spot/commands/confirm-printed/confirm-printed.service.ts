import { Injectable } from '@nestjs/common';
import { CommandHandlerFor } from '@bf/command-bus';
import type { CommandHandler, Result } from '@bf/kernel';
import { SpotChange, withoutReason, type SpotVersion } from '../../application/spot-change.js';
import { ConfirmSpotPrinted, type ConfirmSpotPrintedRefusal } from './confirm-printed.command.js';

/** `spot.confirmPrinted` (specs/spot-lifecycle, State machine). */
@Injectable()
@CommandHandlerFor(ConfirmSpotPrinted)
export class ConfirmSpotPrintedService implements CommandHandler<ConfirmSpotPrinted> {
  constructor(private readonly change: SpotChange) {}

  execute(command: ConfirmSpotPrinted): Promise<Result<SpotVersion, ConfirmSpotPrintedRefusal>> {
    return this.change.apply<ConfirmSpotPrintedRefusal>(command, 'confirmPrinted', (spot, now) =>
      withoutReason(spot.confirmPrinted(now)),
    );
  }
}
