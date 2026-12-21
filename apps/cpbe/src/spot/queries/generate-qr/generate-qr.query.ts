import { Query } from '@bf/kernel';
import type { QrFormat } from '../../application/ports/spot-qr.port.js';

/** The QR of a plate's printed address (`spot.generateQr`); generating it changes nothing (A4). */
export class GenerateSpotQr extends Query {
  constructor(
    readonly actorId: string,
    readonly spotId: string,
    readonly format: QrFormat,
  ) {
    super();
  }
}
