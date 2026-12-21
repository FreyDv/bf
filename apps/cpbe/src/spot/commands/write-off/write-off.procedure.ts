import { Injectable } from '@nestjs/common';
import { CommandBus, CommandMetadataFactory } from '@bf/command-bus';
import type { Result } from '@bf/kernel';
import { WriteOffSpot } from './write-off.command.js';
import type { WriteOffSpotRequest } from './write-off.request.dto.js';

/** The driving adapter of `WriteOffSpot` (ADP-1): the command from the input and the verified actor, then the bus. */
@Injectable()
export class WriteOffSpotProcedure {
  constructor(
    private readonly bus: CommandBus,
    private readonly metadata: CommandMetadataFactory,
  ) {}

  run(
    actorId: string,
    input: WriteOffSpotRequest,
  ): Promise<Result<{ version: number }, { code: string; message: string }>> {
    return this.bus.execute(
      new WriteOffSpot(
        this.metadata.create({ userId: actorId }),
        input.spotId,
        input.expectedVersion,
        input.reason,
      ),
    );
  }
}
