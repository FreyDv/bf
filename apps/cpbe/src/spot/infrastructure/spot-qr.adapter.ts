import { crc32, deflateSync } from 'node:zlib';
import { Injectable } from '@nestjs/common';
import { encodeQR, type QrOpts } from 'qr';
import type { QrFormat, QrImage, SpotQrRenderer } from '../application/ports/spot-qr.port.js';

// 'high' restores up to 30% of the modules: an outdoor metal plate gets scratched, dirty and catches glare (ADR-034).
// The quiet zone of 4 modules is the minimum ISO/IEC 18004 asks for, so a scanner finds the symbol on any background.
const OPTIONS: QrOpts = { ecc: 'high', border: 4 };
// Pixels per module of the PNG: big enough to print without resampling blur, small enough to stay a few kilobytes.
const SCALE = 10;
const DARK = 0x00;
const LIGHT = 0xff;
const PNG_SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

/** The QR of a printed address, drawn by the `qr` package; the PNG is assembled here (ADR-034 items 1, 2). */
@Injectable()
export class QrSpotQrRenderer implements SpotQrRenderer {
  render(address: string, format: QrFormat): QrImage {
    if (format === 'svg') {
      return {
        mimeType: 'image/svg+xml',
        bytes: new TextEncoder().encode(encodeQR(address, 'svg', OPTIONS)),
      };
    }
    return { mimeType: 'image/png', bytes: png(encodeQR(address, 'raw', OPTIONS), SCALE) };
  }
}

/** An 8-bit grayscale PNG of the module matrix (border included), each module `scale` pixels square. */
function png(modules: boolean[][], scale: number): Uint8Array {
  const size = modules.length * scale;
  // Every scanline starts with filter type 0 (None): the image is two flat colours, deflate packs it well as is.
  const stride = size + 1;
  const pixels = new Uint8Array(stride * size);
  modules.forEach((row, y) => {
    const line = new Uint8Array(stride);
    row.forEach((dark, x) => line.fill(dark ? DARK : LIGHT, 1 + x * scale, 1 + (x + 1) * scale));
    for (let dy = 0; dy < scale; dy++) pixels.set(line, (y * scale + dy) * stride);
  });

  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, size);
  view.setUint32(4, size);
  header.set([8, 0, 0, 0, 0], 8); // bit depth 8, colour type 0 (grayscale), deflate, adaptive filtering, no interlace
  return concat([
    PNG_SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

/** length, type, data, CRC-32 of type and data (PNG 5.3). */
function chunk(type: string, data: Uint8Array): Uint8Array {
  const typeAndData = concat([new TextEncoder().encode(type), data]);
  const out = new Uint8Array(8 + typeAndData.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(typeAndData, 4);
  view.setUint32(4 + typeAndData.length, crc32(typeAndData));
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
