import { crc32, inflateSync } from 'node:zlib';
import { decodeQR } from 'qr/decode.js';
import { describe, expect, it } from 'vitest';
import { QrSpotQrRenderer } from './spot-qr.adapter.js';

// The address printed on a plate (spec, acceptance criteria): the QR must read back to exactly this string.
const ADDRESS = 'https://cp.malinina.ca/spot/0b8f6c1e-2d3a-4f5b-9c7d-1e2f3a4b5c6d';

/** A grayscale buffer as the decoder's RGBA input. */
function rgba(width: number, height: number, gray: Uint8Array) {
  const data = new Uint8Array(width * height * 4);
  gray.forEach((value, i) => data.set([value, value, value, 255], i * 4));
  return { width, height, data };
}

/** Reads the PNG back chunk by chunk, checking the signature and every CRC, and returns its pixels. */
function readPng(bytes: Uint8Array) {
  expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: { type: string; data: Uint8Array }[] = [];
  for (let at = 8; at < bytes.length;) {
    const length = view.getUint32(at);
    const typeAndData = bytes.subarray(at + 4, at + 8 + length);
    expect(view.getUint32(at + 8 + length)).toBe(crc32(typeAndData));
    chunks.push({
      type: new TextDecoder().decode(typeAndData.subarray(0, 4)),
      data: typeAndData.subarray(4),
    });
    at += 12 + length;
  }
  expect(chunks.map((c) => c.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
  const [header, idat] = chunks as [(typeof chunks)[0], (typeof chunks)[0]];
  const ihdr = new DataView(header.data.buffer, header.data.byteOffset, header.data.byteLength);
  const width = ihdr.getUint32(0);
  const height = ihdr.getUint32(4);
  expect([...header.data.subarray(8)]).toEqual([8, 0, 0, 0, 0]);

  const raw = inflateSync(idat.data);
  expect(raw.length).toBe((width + 1) * height);
  const gray = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    expect(raw[y * (width + 1)]).toBe(0);
    gray.set(raw.subarray(y * (width + 1) + 1, (y + 1) * (width + 1)), y * width);
  }
  return { width, height, gray };
}

/**
 * Rasterises the SVG the library emits: a viewBox in modules and one path of rectilinear subpaths (M, h, v, H, V, Z),
 * filled black on white with the even-odd rule, `scale` pixels per module.
 */
function rasteriseSvg(svg: string, scale: number) {
  const box = /viewBox="0 0 (\d+) (\d+)"/.exec(svg);
  const path = /<path d="([^"]+)"/.exec(svg);
  expect(box).not.toBeNull();
  expect(path).not.toBeNull();
  expect(svg).not.toMatch(/fill="(?!#000|black)/);
  const width = Number(box![1]) * scale;
  const height = Number(box![2]) * scale;

  // Vertical edges only: a horizontal scanline crosses nothing else in a rectilinear outline.
  const edges: { x: number; y0: number; y1: number }[] = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  const lineTo = (nx: number, ny: number) => {
    if (nx === x && ny !== y) edges.push({ x, y0: Math.min(y, ny), y1: Math.max(y, ny) });
    x = nx;
    y = ny;
  };
  for (const [, command, args] of path![1]!.matchAll(/([MmHhVvZz])([^MmHhVvZz]*)/g)) {
    const n =
      args!.trim() === ''
        ? []
        : args!
            .trim()
            .split(/[\s,]+/)
            .map(Number);
    switch (command) {
      case 'M':
        [x, y] = [n[0]!, n[1]!];
        [startX, startY] = [x, y];
        break;
      case 'm':
        [x, y] = [x + n[0]!, y + n[1]!];
        [startX, startY] = [x, y];
        break;
      case 'H':
        lineTo(n[0]!, y);
        break;
      case 'h':
        lineTo(x + n[0]!, y);
        break;
      case 'V':
        lineTo(x, n[0]!);
        break;
      case 'v':
        lineTo(x, y + n[0]!);
        break;
      default:
        lineTo(startX, startY);
    }
  }

  const gray = new Uint8Array(width * height).fill(255);
  for (let py = 0; py < height; py++) {
    const cy = (py + 0.5) / scale;
    const crossings = edges
      .filter((e) => e.y0 <= cy && cy < e.y1)
      .map((e) => e.x * scale)
      .sort((a, b) => a - b);
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      for (let px = Math.ceil(crossings[i]! - 0.5); px + 0.5 < crossings[i + 1]!; px++) {
        gray[py * width + px] = 0;
      }
    }
  }
  return { width, height, gray };
}

describe('QrSpotQrRenderer', () => {
  const renderer = new QrSpotQrRenderer();

  it('draws an SVG that reads back to the printed address', () => {
    const image = renderer.render(ADDRESS, 'svg');
    expect(image.mimeType).toBe('image/svg+xml');
    const svg = new TextDecoder('utf-8', { fatal: true }).decode(image.bytes);
    expect(svg).toMatch(/^<svg /);
    const { width, height, gray } = rasteriseSvg(svg, 8);
    expect(decodeQR(rgba(width, height, gray))).toBe(ADDRESS);
  });

  it('draws a grayscale PNG, 10 pixels per module with a 4-module quiet zone, that reads back to the address', () => {
    const image = renderer.render(ADDRESS, 'png');
    expect(image.mimeType).toBe('image/png');
    const { width, height, gray } = readPng(image.bytes);
    expect(width).toBe(height);
    expect(width % 10).toBe(0);
    // The quiet zone: the first and last 40 rows and columns are light.
    for (let i = 0; i < width * 40; i++) expect(gray[i]).toBe(255);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < 40; x++) {
        expect(gray[y * width + x]).toBe(255);
        expect(gray[y * width + width - 1 - x]).toBe(255);
      }
    }
    expect(gray.every((value) => value === 0 || value === 255)).toBe(true);
    expect(decodeQR(rgba(width, height, gray))).toBe(ADDRESS);
  });

  it('draws the same module grid in both formats', () => {
    const svg = rasteriseSvg(new TextDecoder().decode(renderer.render(ADDRESS, 'svg').bytes), 10);
    const png = readPng(renderer.render(ADDRESS, 'png').bytes);
    expect(png.width).toBe(svg.width);
    expect(png.gray).toEqual(svg.gray);
  });
});
