import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, CommandHandlerFor, ID_GENERATOR } from '@bf/command-bus';
import {
  err,
  ok,
  type Clock,
  type CommandHandler,
  type IdGenerator,
  type Result,
} from '@bf/kernel';
import type { SpotRepository } from '../../application/ports/spot.repository.port.js';
import { SpotChange } from '../../application/spot-change.js';
import { authorizeCreate } from '../../domain/spot-access.domain-service.js';
import { Spot } from '../../domain/spot.aggregate.js';
import { SpotRequestConflictError, type SpotForbiddenError } from '../../domain/spot.errors.js';
import { SPOT_REPOSITORY } from '../../spot.tokens.js';
import { CreateSpot } from './create-spot.command.js';

/** The plate a creation returns; a repeated request gets the same id and the first version. */
export interface CreatedSpot {
  readonly spotId: string;
  readonly version: number;
}

type Refusal = SpotForbiddenError | SpotRequestConflictError;

/**
 * `spot.create` (Interface contracts; Algorithms 3): the right first, then the lock on (actor, request id), then the
 * key. The lock makes a second call with the same key wait for the first and see its row; reading after a UNIQUE
 * violation would be impossible inside the bus transaction Postgres already aborted.
 */
@Injectable()
@CommandHandlerFor(CreateSpot)
export class CreateSpotService implements CommandHandler<CreateSpot, CreatedSpot, Refusal> {
  constructor(
    private readonly change: SpotChange,
    @Inject(SPOT_REPOSITORY) private readonly spots: SpotRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  async execute(command: CreateSpot): Promise<Result<CreatedSpot, Refusal>> {
    const actor = this.change.actorOf(command.metadata);
    const allowed = authorizeCreate(actor);
    if (allowed.isErr()) return err(allowed.error);

    const key = { actorId: actor.id, requestId: command.requestId };
    await this.spots.lockCreation(key);
    const earlier = await this.spots.findCreation(key);
    if (earlier !== null) {
      return earlier.ownerId === command.ownerId
        ? ok({ spotId: earlier.spotId, version: 1 })
        : err(new SpotRequestConflictError());
    }

    const now = this.clock.now();
    const spot = Spot.create(this.ids.next(), command.ownerId, now);
    await this.spots.add(spot, key, {
      actorId: actor.id,
      operation: 'create',
      occurredAt: now,
      reason: null,
    });
    return ok({ spotId: spot.id, version: spot.version });
  }
}
