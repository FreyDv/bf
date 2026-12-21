import { Inject, Injectable } from '@nestjs/common';
import { QueryHandlerFor } from '@bf/command-bus';
import { err, ok, type QueryHandler, type Result } from '@bf/kernel';
import type { SpotRepository } from '../../application/ports/spot.repository.port.js';
import { SpotActors } from '../../application/spot-actors.js';
import { authorize } from '../../domain/spot-access.domain-service.js';
import { SpotNotFoundError, type SpotForbiddenError } from '../../domain/spot.errors.js';
import type { SpotStatus } from '../../domain/spot.types.js';
import { SPOT_REPOSITORY } from '../../spot.tokens.js';
import { GetSpot } from './get-spot.query.js';

/** The read shape of `spot.get`, in primitives (APP-2); the router whitelists it into the response DTO. */
export interface SpotDetails {
  readonly spotId: string;
  readonly ownerId: string;
  readonly status: SpotStatus;
  readonly version: number;
  readonly printedAt: Date | null;
  /** The open installation; null when the plate is not on site. */
  readonly installation: {
    readonly installationId: string;
    readonly location: {
      readonly latitude: number;
      readonly longitude: number;
      readonly address: string | null;
    };
    readonly installedAt: Date;
  } | null;
  readonly content: {
    readonly name: string | null;
    readonly description: string | null;
    readonly findingInstructions: string | null;
    readonly photoIds: readonly string[];
  } | null;
}

/** `spot.get`: the administrator sees every plate, an owner their own; anyone else gets NOT_FOUND (G2). */
@Injectable()
@QueryHandlerFor(GetSpot)
export class GetSpotQueryHandler implements QueryHandler<
  GetSpot,
  SpotDetails,
  SpotNotFoundError | SpotForbiddenError
> {
  constructor(
    @Inject(SPOT_REPOSITORY) private readonly spots: SpotRepository,
    private readonly actors: SpotActors,
  ) {}

  async execute(
    query: GetSpot,
  ): Promise<Result<SpotDetails, SpotNotFoundError | SpotForbiddenError>> {
    const spot = await this.spots.findById(query.spotId);
    if (spot === null) return err(new SpotNotFoundError());
    const access = authorize(this.actors.of(query.actorId), spot.ownerId, 'get');
    if (access.isErr()) return err(access.error);

    const open = spot.openInstallation;
    return ok({
      spotId: spot.id,
      ownerId: spot.ownerId,
      status: spot.status,
      version: spot.version,
      printedAt: spot.printedAt,
      installation:
        open === null
          ? null
          : {
              installationId: open.id,
              location: {
                latitude: open.location.latitude,
                longitude: open.location.longitude,
                address: open.location.address,
              },
              installedAt: open.installedAt,
            },
      content:
        open === null
          ? null
          : {
              name: open.content.name,
              description: open.content.description,
              findingInstructions: open.content.findingInstructions,
              photoIds: open.content.photoIds,
            },
    });
  }
}
