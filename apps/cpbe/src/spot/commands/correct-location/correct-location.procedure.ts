import { Injectable } from '@nestjs/common';
import { CommandBus, CommandMetadataFactory } from '@bf/command-bus';
import type { Result } from '@bf/kernel';
import { CorrectSpotLocation } from './correct-location.command.js';
import type { CorrectSpotLocationRequest } from './correct-location.request.dto.js';

/** The driving adapter of `CorrectSpotLocation` (ADP-1): the command from the input and the verified actor, then the bus. */
@Injectable()
export class CorrectSpotLocationProcedure {
  constructor(
    private readonly bus: CommandBus,
    private readonly metadata: CommandMetadataFactory,
  ) {}

  run(
    actorId: string,
    input: CorrectSpotLocationRequest,
  ): Promise<Result<{ version: number }, { code: string; message: string }>> {
    return this.bus.execute(
      new CorrectSpotLocation(
        this.metadata.create({ userId: actorId }),
        input.spotId,
        input.expectedVersion,
        input.location,
      ),
    );
  }
}
