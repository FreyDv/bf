import { Injectable } from '@nestjs/common';
import { QueryBus } from '@bf/command-bus';
import type { SpotSearchPage } from '../../application/ports/spot-read.port.js';
import { SearchSpots } from './search-spots.query.js';
import type { SearchSpotsRequest } from './search-spots.request.dto.js';

type SpotSearchAnswer = {
  items: {
    spotId: string;
    status: string;
    version: number;
    ownerId: string;
    name: string | null;
  }[];
  total?: number;
};

/** The driving adapter of `SearchSpots` (ADP-1): the scope comes from the actor in the handler, never the input. */
@Injectable()
export class SearchSpotsProcedure {
  constructor(private readonly queries: QueryBus) {}

  async run(actorId: string, input: SearchSpotsRequest): Promise<SpotSearchAnswer> {
    const page = (
      await this.queries.execute<SpotSearchPage>(
        new SearchSpots(actorId, input.filter, input.sort ?? [], input.page),
      )
    )._unsafeUnwrap();
    const items = page.items.map((item) => ({
      spotId: item.spotId,
      status: item.status,
      version: item.version,
      ownerId: item.ownerId,
      name: item.name,
    }));
    return page.total === undefined ? { items } : { items, total: page.total };
  }
}
