import { Inject, Injectable } from '@nestjs/common';
import { QueryHandlerFor } from '@bf/command-bus';
import { err, ok, type QueryHandler, type Result } from '@bf/kernel';
import type { QrImage, SpotQrRenderer } from '../../application/ports/spot-qr.port.js';
import type { SpotRepository } from '../../application/ports/spot.repository.port.js';
import { SpotActors } from '../../application/spot-actors.js';
import { authorize } from '../../domain/spot-access.domain-service.js';
import { SpotNotFoundError, type SpotForbiddenError } from '../../domain/spot.errors.js';
import { printedAddress } from '../../domain/spot.types.js';
import { SPOT_QR, SPOT_REPOSITORY } from '../../spot.tokens.js';
import { GenerateSpotQr } from './generate-qr.query.js';

type Refusal = SpotNotFoundError | SpotForbiddenError;

/** `spot.generateQr`: in any state, the archive included; one address per plate for its whole life (A4, BDR-003). */
@Injectable()
@QueryHandlerFor(GenerateSpotQr)
export class GenerateSpotQrQueryHandler implements QueryHandler<GenerateSpotQr, QrImage, Refusal> {
  constructor(
    @Inject(SPOT_REPOSITORY) private readonly spots: SpotRepository,
    @Inject(SPOT_QR) private readonly qr: SpotQrRenderer,
    private readonly actors: SpotActors,
  ) {}

  async execute(query: GenerateSpotQr): Promise<Result<QrImage, Refusal>> {
    const spot = await this.spots.findById(query.spotId);
    if (spot === null) return err(new SpotNotFoundError());
    const access = authorize(this.actors.of(query.actorId), spot.ownerId, 'generateQr');
    if (access.isErr()) return err(access.error);
    return ok(this.qr.render(printedAddress(spot.id), query.format));
  }
}
