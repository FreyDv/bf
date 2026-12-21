import { Query } from '@bf/kernel';
import type {
  SpotNotFoundError,
  SpotForbiddenError,
  SpotInvalidTransitionError,
} from '../../domain/spot.errors.js';

export interface SpotPhotoUploadLink {
  readonly photoId: string;
  readonly uploadUrl: string;
}

export type RequestSpotPhotoUploadRefusal =
  SpotNotFoundError | SpotForbiddenError | SpotInvalidTransitionError;

/** A link to upload one photo of the open installation (`spot.photoUpload`); it writes nothing to the database. */
export class RequestSpotPhotoUpload extends Query<
  SpotPhotoUploadLink,
  RequestSpotPhotoUploadRefusal
> {
  constructor(
    readonly actorId: string,
    readonly spotId: string,
    readonly contentType: string,
    readonly size: number,
  ) {
    super();
  }
}
