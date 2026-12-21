import { Injectable } from '@nestjs/common';
import { CommandBus, CommandMetadataFactory } from '@bf/command-bus';
import type { Result } from '@bf/kernel';
import { ConfirmSpotPrinted } from './confirm-printed.command.js';
import type { ConfirmSpotPrintedRequest } from './confirm-printed.request.dto.js';

/** The driving adapter of `ConfirmSpotPrinted` (ADP-1): the command from the input and the verified actor, then the bus. */
@Injectable()
export class ConfirmSpotPrintedProcedure {
  constructor(
    private readonly bus: CommandBus,
    private readonly metadata: CommandMetadataFactory,
  ) {}

  run(
    actorId: string,
    input: ConfirmSpotPrintedRequest,
  ): Promise<Result<{ version: number }, { code: string; message: string }>> {
    return this.bus.execute(
      new ConfirmSpotPrinted(
        this.metadata.create({ userId: actorId }),
        input.spotId,
        input.expectedVersion,
      ),
    );
  }
}
