import { Inject, Injectable } from '@nestjs/common';
import { QueryHandlerFor } from '@bf/command-bus';
import { err, ok, type QueryHandler, type Result } from '@bf/kernel';
import type { SpotRepository } from '../../application/ports/spot.repository.port.js';
import { SpotActors } from '../../application/spot-actors.js';
import { authorize } from '../../domain/spot-access.domain-service.js';
import { SpotNotFoundError } from '../../domain/spot.errors.js';
import { SPOT_REPOSITORY } from '../../spot.tokens.js';
import { GetSpot, type GetSpotRefusal, type SpotDetails } from './get-spot.query.js';

/** `spot.get`: the administrator sees every plate, an owner their own; anyone else gets NOT_FOUND (G2). */
@Injectable()
@QueryHandlerFor(GetSpot)
export class GetSpotQueryHandler implements QueryHandler<GetSpot> {
  constructor(
    @Inject(SPOT_REPOSITORY) private readonly spots: SpotRepository,
    private readonly actors: SpotActors,
  ) {}

  async execute(query: GetSpot): Promise<Result<SpotDetails, GetSpotRefusal>> {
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
