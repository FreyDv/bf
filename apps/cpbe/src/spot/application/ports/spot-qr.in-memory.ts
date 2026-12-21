import type { QrFormat, QrImage, SpotQrRenderer } from './spot-qr.port.js';

/** The in-memory double of SpotQrRenderer (TST-5): the bytes are the address itself, so a test reads what was encoded. */
export class InMemorySpotQrRenderer implements SpotQrRenderer {
  render(address: string, format: QrFormat): QrImage {
    return {
      mimeType: format === 'svg' ? 'image/svg+xml' : 'image/png',
      bytes: new TextEncoder().encode(address),
    };
  }
}
