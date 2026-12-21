import { Query } from '@bf/kernel';

/** A link to upload one photo of the open installation (`spot.photoUpload`); it writes nothing to the database. */
export class RequestSpotPhotoUpload extends Query {
  constructor(
    readonly actorId: string,
    readonly spotId: string,
    readonly contentType: string,
    readonly size: number,
  ) {
    super();
  }
}
