import { Inject, Injectable } from '@nestjs/common';
import { QueryHandlerFor } from '@bf/command-bus';
import { ok, type QueryHandler, type Result } from '@bf/kernel';
import type { SpotPhotos } from '../../application/ports/spot-photos.port.js';
import type { SpotRepository } from '../../application/ports/spot.repository.port.js';
import { SPOT_PHOTOS, SPOT_REPOSITORY } from '../../spot.tokens.js';
import { ViewSpot } from './view-spot.query.js';

/** What a visitor sees: the card of an ACTIVE plate, or only that there is nothing to see. */
export type SpotView =
  | { readonly available: false }
  | {
      readonly available: true;
      readonly name: string | null;
      readonly description: string;
      readonly findingInstructions: string;
      readonly location: {
        readonly latitude: number;
        readonly longitude: number;
        readonly address: string | null;
      };
      /** Links valid for 10 minutes, in the card's order; a lost file is left out (G12). */
      readonly photos: readonly string[];
    };

const UNAVAILABLE: SpotView = Object.freeze({ available: false });

/**
 * `spot.view`: checked on every read - only ACTIVE with an open installation is shown (Interface contracts). A hidden
 * and an unknown plate answer the same, so the answer does not tell them apart (G6); no owner, status or version.
 */
@Injectable()
@QueryHandlerFor(ViewSpot)
export class ViewSpotQueryHandler implements QueryHandler<ViewSpot, SpotView> {
  constructor(
    @Inject(SPOT_REPOSITORY) private readonly spots: SpotRepository,
    @Inject(SPOT_PHOTOS) private readonly photos: SpotPhotos,
  ) {}

  async execute(query: ViewSpot): Promise<Result<SpotView, never>> {
    const spot = await this.spots.findById(query.spotId);
    const open = spot?.openInstallation ?? null;
    if (spot === null || !spot.isVisible || open === null) return ok(UNAVAILABLE);
    const { description, findingInstructions } = open.content;
    if (description === null || findingInstructions === null) {
      throw new Error(`spot ${spot.id}: an ACTIVE card is incomplete`);
    }
    return ok({
      available: true,
      name: open.content.name,
      description,
      findingInstructions,
      location: {
        latitude: open.location.latitude,
        longitude: open.location.longitude,
        address: open.location.address,
      },
      photos: await this.photos.viewUrls(open.id, open.content.photoIds),
    });
  }
}
