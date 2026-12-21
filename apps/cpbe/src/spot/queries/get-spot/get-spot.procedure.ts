import { Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { QueryBus } from '@bf/command-bus';
import type { Result } from '@bf/kernel';
import type { SpotDetailsResponse } from '../../dtos/spot-details.response.dto.js';
import { GetSpot } from './get-spot.query.js';
import type { SpotDetails } from './get-spot.query-handler.js';
import type { GetSpotRequest } from './get-spot.request.dto.js';

/** The driving adapter of `GetSpot` (ADP-1); the answer is built field by field, dates as ISO UTC (ADP-4). */
@Injectable()
export class GetSpotProcedure {
  constructor(private readonly queries: QueryBus) {}

  async run(
    actorId: string,
    input: GetSpotRequest,
  ): Promise<Result<z.input<typeof SpotDetailsResponse>, { code: string; message: string }>> {
    const result = await this.queries.execute<SpotDetails, { code: string; message: string }>(
      new GetSpot(actorId, input.spotId),
    );
    return result.map((spot) => ({
      spotId: spot.spotId,
      ownerId: spot.ownerId,
      status: spot.status,
      version: spot.version,
      printedAt: spot.printedAt?.toISOString() ?? null,
      installation:
        spot.installation === null
          ? null
          : {
              installationId: spot.installation.installationId,
              location: {
                latitude: spot.installation.location.latitude,
                longitude: spot.installation.location.longitude,
                address: spot.installation.location.address,
              },
              installedAt: spot.installation.installedAt.toISOString(),
            },
      content:
        spot.content === null
          ? null
          : {
              name: spot.content.name,
              description: spot.content.description,
              findingInstructions: spot.content.findingInstructions,
              photoIds: [...spot.content.photoIds],
            },
    }));
  }
}
