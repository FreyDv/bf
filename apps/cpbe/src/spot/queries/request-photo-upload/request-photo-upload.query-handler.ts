import { Inject, Injectable } from '@nestjs/common';
import { ID_GENERATOR, QueryHandlerFor } from '@bf/command-bus';
import { err, ok, type IdGenerator, type QueryHandler, type Result } from '@bf/kernel';
import type { SpotPhotos } from '../../application/ports/spot-photos.port.js';
import type { SpotRepository } from '../../application/ports/spot.repository.port.js';
import { SpotActors } from '../../application/spot-actors.js';
import { authorize } from '../../domain/spot-access.domain-service.js';
import { SpotInvalidTransitionError, SpotNotFoundError } from '../../domain/spot.errors.js';
import { SPOT_PHOTOS, SPOT_REPOSITORY } from '../../spot.tokens.js';
import {
  RequestSpotPhotoUpload,
  type RequestSpotPhotoUploadRefusal,
  type SpotPhotoUploadLink,
} from './request-photo-upload.query.js';

/**
 * `spot.photoUpload`: the administrator or the plate's owner, only while the plate is on site; the key binds the file
 * to the open installation, so it cannot serve another one (Interface contracts). A visitor gets NOT_FOUND (G11).
 */
@Injectable()
@QueryHandlerFor(RequestSpotPhotoUpload)
export class RequestSpotPhotoUploadQueryHandler implements QueryHandler<RequestSpotPhotoUpload> {
  constructor(
    @Inject(SPOT_REPOSITORY) private readonly spots: SpotRepository,
    @Inject(SPOT_PHOTOS) private readonly photos: SpotPhotos,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
    private readonly actors: SpotActors,
  ) {}

  async execute(
    query: RequestSpotPhotoUpload,
  ): Promise<Result<SpotPhotoUploadLink, RequestSpotPhotoUploadRefusal>> {
    const spot = await this.spots.findById(query.spotId);
    if (spot === null) return err(new SpotNotFoundError());
    const access = authorize(this.actors.of(query.actorId), spot.ownerId, 'photoUpload');
    if (access.isErr()) return err(access.error);
    const installation = spot.openInstallation;
    if (installation === null) return err(new SpotInvalidTransitionError());

    const photoId = this.ids.next();
    const uploadUrl = await this.photos.uploadUrl({
      installationId: installation.id,
      photoId,
      contentType: query.contentType,
      size: query.size,
    });
    return ok({ photoId, uploadUrl });
  }
}
