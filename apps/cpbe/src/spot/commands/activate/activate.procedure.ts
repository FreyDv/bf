import { Injectable } from '@nestjs/common';
import { CommandBus, CommandMetadataFactory } from '@bf/command-bus';
import type { Result } from '@bf/kernel';
import { ActivateSpot } from './activate.command.js';
import type { ActivateSpotRequest } from './activate.request.dto.js';

/** The driving adapter of `ActivateSpot` (ADP-1): the command from the input and the verified actor, then the bus. */
@Injectable()
export class ActivateSpotProcedure {
  constructor(
    private readonly bus: CommandBus,
    private readonly metadata: CommandMetadataFactory,
  ) {}

  run(
    actorId: string,
    input: ActivateSpotRequest,
  ): Promise<Result<{ version: number }, { code: string; message: string }>> {
    return this.bus.execute(
      new ActivateSpot(
        this.metadata.create({ userId: actorId }),
        input.spotId,
        input.expectedVersion,
      ),
    );
  }
}
