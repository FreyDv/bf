import { Injectable } from '@nestjs/common';
import { CommandBus, CommandMetadataFactory } from '@bf/command-bus';
import type { Result } from '@bf/kernel';
import { UpdateSpotContent } from './update-content.command.js';
import type { UpdateSpotContentRequest } from './update-content.request.dto.js';

/** The driving adapter of `UpdateSpotContent` (ADP-1): the command from the input and the verified actor, then the bus. */
@Injectable()
export class UpdateSpotContentProcedure {
  constructor(
    private readonly bus: CommandBus,
    private readonly metadata: CommandMetadataFactory,
  ) {}

  run(
    actorId: string,
    input: UpdateSpotContentRequest,
  ): Promise<Result<{ version: number }, { code: string; message: string }>> {
    return this.bus.execute(
      new UpdateSpotContent(
        this.metadata.create({ userId: actorId }),
        input.spotId,
        input.expectedVersion,
        input.content,
      ),
    );
  }
}
