import { Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { QueryBus } from '@bf/command-bus';
import type { SpotViewResponse } from '../../dtos/spot-details.response.dto.js';
import { ViewSpot } from './view-spot.query.js';
import type { SpotView } from './view-spot.query-handler.js';
import type { ViewSpotRequest } from './view-spot.request.dto.js';

/** The driving adapter of `ViewSpot` (ADP-1): a signed-in visitor; never an error, a hidden plate is unavailable. */
@Injectable()
export class ViewSpotProcedure {
  constructor(private readonly queries: QueryBus) {}

  async run(input: ViewSpotRequest): Promise<z.input<typeof SpotViewResponse>> {
    const view = (await this.queries.execute<SpotView>(new ViewSpot(input.spotId)))._unsafeUnwrap();
    if (!view.available) return { available: false };
    return {
      available: true,
      name: view.name,
      description: view.description,
      findingInstructions: view.findingInstructions,
      location: {
        latitude: view.location.latitude,
        longitude: view.location.longitude,
        address: view.location.address,
      },
      photos: [...view.photos],
    };
  }
}
