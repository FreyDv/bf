import { Inject, Injectable } from '@nestjs/common';
import { QueryHandlerFor } from '@bf/command-bus';
import { ok, type QueryHandler, type Result } from '@bf/kernel';
import type { SpotReadPort, SpotSearchPage } from '../../application/ports/spot-read.port.js';
import { SpotActors } from '../../application/spot-actors.js';
import { SPOT_READ } from '../../spot.tokens.js';
import { SearchSpots } from './search-spots.query.js';

/**
 * `spot.search`: the scope - every plate for the administrator, the owner's own otherwise - is applied outside the
 * caller's filter, to the rows and to the count (QRY-17, G1, G5).
 */
@Injectable()
@QueryHandlerFor(SearchSpots)
export class SearchSpotsQueryHandler implements QueryHandler<SearchSpots, SpotSearchPage> {
  constructor(
    @Inject(SPOT_READ) private readonly read: SpotReadPort,
    private readonly actors: SpotActors,
  ) {}

  async execute(query: SearchSpots): Promise<Result<SpotSearchPage, never>> {
    const actor = this.actors.of(query.actorId);
    return ok(
      await this.read.search({
        ownerId: actor.isAdmin ? null : actor.id,
        ...(query.filter === undefined ? {} : { filter: query.filter }),
        sort: query.sort,
        limit: query.page.limit,
        offset: query.page.offset,
        total: query.page.total,
      }),
    );
  }
}
