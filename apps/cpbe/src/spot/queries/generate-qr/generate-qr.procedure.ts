import { Injectable } from '@nestjs/common';
import { QueryBus } from '@bf/command-bus';
import type { Result } from '@bf/kernel';
import type { QrImage } from '../../application/ports/spot-qr.port.js';
import { GenerateSpotQr } from './generate-qr.query.js';
import type { GenerateSpotQrRequest } from './generate-qr.request.dto.js';

/** The driving adapter of `GenerateSpotQr` (ADP-1): the image goes over JSON as base64. */
@Injectable()
export class GenerateSpotQrProcedure {
  constructor(private readonly queries: QueryBus) {}

  async run(
    actorId: string,
    input: GenerateSpotQrRequest,
  ): Promise<
    Result<{ mimeType: QrImage['mimeType']; base64: string }, { code: string; message: string }>
  > {
    const result = await this.queries.execute<QrImage, { code: string; message: string }>(
      new GenerateSpotQr(actorId, input.spotId, input.format),
    );
    return result.map((image) => ({
      mimeType: image.mimeType,
      base64: Buffer.from(image.bytes).toString('base64'),
    }));
  }
}
