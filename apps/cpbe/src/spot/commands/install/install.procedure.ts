import { Injectable } from '@nestjs/common';
import { CommandBus, CommandMetadataFactory } from '@bf/command-bus';
import type { Result } from '@bf/kernel';
import { InstallSpot } from './install.command.js';
import type { InstallSpotRequest } from './install.request.dto.js';

/** The driving adapter of `InstallSpot` (ADP-1): the command from the input and the verified actor, then the bus. */
@Injectable()
export class InstallSpotProcedure {
  constructor(
    private readonly bus: CommandBus,
    private readonly metadata: CommandMetadataFactory,
  ) {}

  run(
    actorId: string,
    input: InstallSpotRequest,
  ): Promise<Result<{ version: number }, { code: string; message: string }>> {
    return this.bus.execute(
      new InstallSpot(
        this.metadata.create({ userId: actorId }),
        input.spotId,
        input.expectedVersion,
        input.location,
      ),
    );
  }
}
