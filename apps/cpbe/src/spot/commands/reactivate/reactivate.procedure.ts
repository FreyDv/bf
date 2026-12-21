import { Injectable } from '@nestjs/common';
import { CommandBus, CommandMetadataFactory } from '@bf/command-bus';
import type { Result } from '@bf/kernel';
import { ReactivateSpot } from './reactivate.command.js';
import type { ReactivateSpotRequest } from './reactivate.request.dto.js';

/** The driving adapter of `ReactivateSpot` (ADP-1): the command from the input and the verified actor, then the bus. */
@Injectable()
export class ReactivateSpotProcedure {
  constructor(
    private readonly bus: CommandBus,
    private readonly metadata: CommandMetadataFactory,
  ) {}

  run(
    actorId: string,
    input: ReactivateSpotRequest,
  ): Promise<Result<{ version: number }, { code: string; message: string }>> {
    return this.bus.execute(
      new ReactivateSpot(
        this.metadata.create({ userId: actorId }),
        input.spotId,
        input.expectedVersion,
      ),
    );
  }
}
