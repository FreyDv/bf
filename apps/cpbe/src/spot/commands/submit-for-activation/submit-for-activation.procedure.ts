import { Injectable } from '@nestjs/common';
import { CommandBus, CommandMetadataFactory } from '@bf/command-bus';
import type { Result } from '@bf/kernel';
import { SubmitSpotForActivation } from './submit-for-activation.command.js';
import type { SubmitSpotForActivationRequest } from './submit-for-activation.request.dto.js';

/** The driving adapter of `SubmitSpotForActivation` (ADP-1): the command from the input and the verified actor, then the bus. */
@Injectable()
export class SubmitSpotForActivationProcedure {
  constructor(
    private readonly bus: CommandBus,
    private readonly metadata: CommandMetadataFactory,
  ) {}

  run(
    actorId: string,
    input: SubmitSpotForActivationRequest,
  ): Promise<Result<{ version: number }, { code: string; message: string }>> {
    return this.bus.execute(
      new SubmitSpotForActivation(
        this.metadata.create({ userId: actorId }),
        input.spotId,
        input.expectedVersion,
      ),
    );
  }
}
