import { Query } from '@bf/kernel';
import type { QrFormat, QrImage } from '../../application/ports/spot-qr.port.js';
import type { SpotNotFoundError, SpotForbiddenError } from '../../domain/spot.errors.js';

export type GenerateSpotQrRefusal = SpotNotFoundError | SpotForbiddenError;

/** The QR of a plate's printed address (`spot.generateQr`); generating it changes nothing (A4). */
export class GenerateSpotQr extends Query<QrImage, GenerateSpotQrRefusal> {
  constructor(
    readonly actorId: string,
    readonly spotId: string,
    readonly format: QrFormat,
  ) {
    super();
  }
}
