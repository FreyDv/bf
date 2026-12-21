import { Injectable } from '@nestjs/common';
import { CommandBus, CommandMetadataFactory } from '@bf/command-bus';
import type { Result } from '@bf/kernel';
import { ArchiveSpot } from './archive.command.js';
import type { ArchiveSpotRequest } from './archive.request.dto.js';

/** The driving adapter of `ArchiveSpot` (ADP-1): the command from the input and the verified actor, then the bus. */
@Injectable()
export class ArchiveSpotProcedure {
  constructor(
    private readonly bus: CommandBus,
    private readonly metadata: CommandMetadataFactory,
  ) {}

  run(
    actorId: string,
    input: ArchiveSpotRequest,
  ): Promise<Result<{ version: number }, { code: string; message: string }>> {
    return this.bus.execute(
      new ArchiveSpot(
        this.metadata.create({ userId: actorId }),
        input.spotId,
        input.expectedVersion,
      ),
    );
  }
}
