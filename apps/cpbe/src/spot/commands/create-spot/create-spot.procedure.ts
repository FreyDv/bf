import { Injectable } from '@nestjs/common';
import { CommandBus, CommandMetadataFactory } from '@bf/command-bus';
import type { Result } from '@bf/kernel';
import { CreateSpot } from './create-spot.command.js';
import type { CreateSpotRequest } from './create-spot.request.dto.js';

/** The driving adapter of `CreateSpot` (ADP-1): the command from the input and the verified actor, then the bus. */
@Injectable()
export class CreateSpotProcedure {
  constructor(
    private readonly bus: CommandBus,
    private readonly metadata: CommandMetadataFactory,
  ) {}

  run(
    actorId: string,
    input: CreateSpotRequest,
  ): Promise<Result<{ spotId: string; version: number }, { code: string; message: string }>> {
    return this.bus.execute(
      new CreateSpot(this.metadata.create({ userId: actorId }), input.ownerId, input.requestId),
    );
  }
}
