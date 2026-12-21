export type QrFormat = 'svg' | 'png';

export interface QrImage {
  readonly mimeType: 'image/svg+xml' | 'image/png';
  readonly bytes: Uint8Array;
}

/** Draws the QR of a printed address (ADR-034); the library stays behind this port (APP-12, DEP-4). */
export interface SpotQrRenderer {
  render(address: string, format: QrFormat): QrImage;
}
