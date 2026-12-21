import { Injectable } from '@nestjs/common';
import { CommandBus, CommandMetadataFactory } from '@bf/command-bus';
import type { Result } from '@bf/kernel';
import { ReinstallSpot } from './reinstall.command.js';
import type { ReinstallSpotRequest } from './reinstall.request.dto.js';

/** The driving adapter of `ReinstallSpot` (ADP-1): the command from the input and the verified actor, then the bus. */
@Injectable()
export class ReinstallSpotProcedure {
  constructor(
    private readonly bus: CommandBus,
    private readonly metadata: CommandMetadataFactory,
  ) {}

  run(
    actorId: string,
    input: ReinstallSpotRequest,
  ): Promise<Result<{ version: number }, { code: string; message: string }>> {
    return this.bus.execute(
      new ReinstallSpot(
        this.metadata.create({ userId: actorId }),
        input.spotId,
        input.expectedVersion,
        input.location,
      ),
    );
  }
}
