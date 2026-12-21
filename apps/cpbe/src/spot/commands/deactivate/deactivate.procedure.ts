import { Injectable } from '@nestjs/common';
import { CommandBus, CommandMetadataFactory } from '@bf/command-bus';
import type { Result } from '@bf/kernel';
import { DeactivateSpot } from './deactivate.command.js';
import type { DeactivateSpotRequest } from './deactivate.request.dto.js';

/** The driving adapter of `DeactivateSpot` (ADP-1): the command from the input and the verified actor, then the bus. */
@Injectable()
export class DeactivateSpotProcedure {
  constructor(
    private readonly bus: CommandBus,
    private readonly metadata: CommandMetadataFactory,
  ) {}

  run(
    actorId: string,
    input: DeactivateSpotRequest,
  ): Promise<Result<{ version: number }, { code: string; message: string }>> {
    return this.bus.execute(
      new DeactivateSpot(
        this.metadata.create({ userId: actorId }),
        input.spotId,
        input.expectedVersion,
      ),
    );
  }
}
