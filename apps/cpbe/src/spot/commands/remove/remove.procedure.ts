import { Injectable } from '@nestjs/common';
import { CommandBus, CommandMetadataFactory } from '@bf/command-bus';
import type { Result } from '@bf/kernel';
import { RemoveSpot } from './remove.command.js';
import type { RemoveSpotRequest } from './remove.request.dto.js';

/** The driving adapter of `RemoveSpot` (ADP-1): the command from the input and the verified actor, then the bus. */
@Injectable()
export class RemoveSpotProcedure {
  constructor(
    private readonly bus: CommandBus,
    private readonly metadata: CommandMetadataFactory,
  ) {}

  run(
    actorId: string,
    input: RemoveSpotRequest,
  ): Promise<Result<{ version: number }, { code: string; message: string }>> {
    return this.bus.execute(
      new RemoveSpot(
        this.metadata.create({ userId: actorId }),
        input.spotId,
        input.expectedVersion,
      ),
    );
  }
}
