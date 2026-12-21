import { Inject, Injectable } from '@nestjs/common';
import { CommandHandlerFor } from '@bf/command-bus';
import { err, type CommandHandler, type Result } from '@bf/kernel';
import type { SpotPhotos } from '../../application/ports/spot-photos.port.js';
import {
  SpotChange,
  withoutReason,
  type SpotAccessRefusal,
  type SpotVersion,
} from '../../application/spot-change.js';
import {
  SpotInvalidMediaError,
  type SpotIncompleteContentError,
  type SpotInvalidTransitionError,
} from '../../domain/spot.errors.js';
import { SpotContent } from '../../domain/value-objects/spot-content.value-object.js';
import { SPOT_PHOTOS } from '../../spot.tokens.js';
import { UpdateSpotContent } from './update-content.command.js';

type Refusal =
  | SpotAccessRefusal
  | SpotInvalidMediaError
  | SpotInvalidTransitionError
  | SpotIncompleteContentError;

/**
 * `spot.updateContent`: the photos must be uploaded under the open installation (B5) - the domain cannot see storage, so
 * the handler asks the port before the aggregate gets the card (Algorithms 1: photos before the transition).
 */
@Injectable()
@CommandHandlerFor(UpdateSpotContent)
export class UpdateSpotContentService implements CommandHandler<
  UpdateSpotContent,
  SpotVersion,
  Refusal
> {
  constructor(
    private readonly change: SpotChange,
    @Inject(SPOT_PHOTOS) private readonly photos: SpotPhotos,
  ) {}

  execute(command: UpdateSpotContent): Promise<Result<SpotVersion, Refusal>> {
    return this.change.apply<Refusal>(command, 'updateContent', async (spot) => {
      const content = SpotContent.create(command.content);
      if (content.isErr()) return err(content.error);
      const photoIds = content.value.photoIds;
      if (photoIds.length > 0) {
        const installation = spot.openInstallation;
        if (installation === null || !(await this.photos.areUploaded(installation.id, photoIds))) {
          return err(new SpotInvalidMediaError());
        }
      }
      return withoutReason(spot.updateContent(content.value));
    });
  }
}
