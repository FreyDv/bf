import { Injectable } from '@nestjs/common';
import { QueryBus } from '@bf/command-bus';
import type { Result } from '@bf/kernel';
import { RequestSpotPhotoUpload } from './request-photo-upload.query.js';
import type { SpotPhotoUploadLink } from './request-photo-upload.query-handler.js';
import type { RequestSpotPhotoUploadRequest } from './request-photo-upload.request.dto.js';

/** The driving adapter of `RequestSpotPhotoUpload` (ADP-1). */
@Injectable()
export class RequestSpotPhotoUploadProcedure {
  constructor(private readonly queries: QueryBus) {}

  async run(
    actorId: string,
    input: RequestSpotPhotoUploadRequest,
  ): Promise<Result<{ photoId: string; uploadUrl: string }, { code: string; message: string }>> {
    const result = await this.queries.execute<
      SpotPhotoUploadLink,
      { code: string; message: string }
    >(new RequestSpotPhotoUpload(actorId, input.spotId, input.contentType, input.size));
    return result.map((link) => ({ photoId: link.photoId, uploadUrl: link.uploadUrl }));
  }
}
