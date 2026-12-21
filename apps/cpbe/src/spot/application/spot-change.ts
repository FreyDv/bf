import { Inject, Injectable } from '@nestjs/common';
import { CLOCK } from '@bf/command-bus';
import { err, ok, type Clock, type CommandMetadata, type Result } from '@bf/kernel';
import {
  authorize,
  type SpotActor,
  type SpotOperation,
} from '../domain/spot-access.domain-service.js';
import { SpotActors } from './spot-actors.js';
import type { Spot } from '../domain/spot.aggregate.js';
import {
  SpotForbiddenError,
  SpotNotFoundError,
  SpotVersionConflictError,
} from '../domain/spot.errors.js';
import { SPOT_REPOSITORY } from '../spot.tokens.js';
import type { SpotRepository } from './ports/spot.repository.port.js';

/** What every command on an existing plate carries (Interface contracts). */
export interface SpotCommandInput {
  readonly metadata: CommandMetadata;
  readonly spotId: string;
  readonly expectedVersion: number;
}

/** What a command returns: only the new version (APP-7). */
export interface SpotVersion {
  readonly version: number;
}

/** The refusals every command on an existing plate can return before its own checks. */
export type SpotAccessRefusal = SpotNotFoundError | SpotForbiddenError | SpotVersionConflictError;

/** The reason a change writes to the audit log; null for every operation but a rejection and a write-off. */
export type AuditReason = string | null;

/**
 * The steps the commands on an existing plate share (STR-4, DEP-8), in the order of Algorithms 1: visibility
 * (NOT_FOUND), right (FORBIDDEN), version (VERSION_CONFLICT), then the slice's own `change` - field values, photos,
 * transition, completeness - and the save with its audit row. A refusal anywhere writes nothing: the bus rolls the
 * transaction back on `err` (ADR-020).
 */
@Injectable()
export class SpotChange {
  constructor(
    @Inject(SPOT_REPOSITORY) private readonly spots: SpotRepository,
    private readonly actors: SpotActors,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The actor of a command: `userId` of its metadata, which the driving adapter set from the verified token. */
  actorOf(metadata: CommandMetadata): SpotActor {
    return this.actors.of(metadata.userId);
  }

  async apply<E>(
    command: SpotCommandInput,
    operation: SpotOperation,
    change: (spot: Spot, now: Date) => Result<AuditReason, E> | Promise<Result<AuditReason, E>>,
  ): Promise<Result<SpotVersion, SpotAccessRefusal | E>> {
    const actor = this.actorOf(command.metadata);
    const spot = await this.spots.findById(command.spotId);
    if (spot === null) return err(new SpotNotFoundError());
    const access = authorize(actor, spot.ownerId, operation);
    if (access.isErr()) return err(access.error);
    if (spot.version !== command.expectedVersion) return err(new SpotVersionConflictError());

    const now = this.clock.now();
    const changed = await change(spot, now);
    if (changed.isErr()) return err(changed.error);

    const saved = await this.spots.save(spot, {
      actorId: actor.id,
      operation,
      occurredAt: now,
      reason: changed.value,
    });
    if (!saved) return err(new SpotVersionConflictError());
    return ok({ version: spot.version });
  }
}

/** A domain result with no reason for the audit log. */
export const withoutReason = <E>(result: Result<void, E>): Result<AuditReason, E> =>
  result.map(() => null);
