import { Injectable } from '@nestjs/common';
import { CommandBus, CommandMetadataFactory } from '@bf/command-bus';
import type { Result } from '@bf/kernel';
import { RejectSpotActivation } from './reject-activation.command.js';
import type { RejectSpotActivationRequest } from './reject-activation.request.dto.js';

/** The driving adapter of `RejectSpotActivation` (ADP-1): the command from the input and the verified actor, then the bus. */
@Injectable()
export class RejectSpotActivationProcedure {
  constructor(
    private readonly bus: CommandBus,
    private readonly metadata: CommandMetadataFactory,
  ) {}

  run(
    actorId: string,
    input: RejectSpotActivationRequest,
  ): Promise<Result<{ version: number }, { code: string; message: string }>> {
    return this.bus.execute(
      new RejectSpotActivation(
        this.metadata.create({ userId: actorId }),
        input.spotId,
        input.expectedVersion,
        input.reason,
      ),
    );
  }
}
