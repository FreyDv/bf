import { describe, expect, it } from 'vitest';
import { OWNER, STRANGER } from '../../application/spot-ports.in-memory.js';
import { spotSteps } from '../../application/spot-steps.in-memory.js';
import { GenerateSpotQr } from './generate-qr.query.js';
import { GenerateSpotQrQueryHandler } from './generate-qr.query-handler.js';

const setup = () => {
  const s = spotSteps();
  const handler = new GenerateSpotQrQueryHandler(s.spots, s.qr, s.actors);
  return {
    ...s,
    qrOf: (actor: string, spotId: string, format: 'svg' | 'png' = 'svg') =>
      handler.execute(new GenerateSpotQr(actor, spotId, format)),
  };
};

describe('GenerateSpotQrQueryHandler', () => {
  it('A1, A4: encodes the printed address in any state and changes no version', async () => {
    const s = setup();
    const spotId = await s.plate('draft');
    const image = (await s.qrOf(OWNER, spotId, 'png'))._unsafeUnwrap();
    expect(image.mimeType).toBe('image/png');
    expect(new TextDecoder().decode(image.bytes)).toBe(`https://cp.malinina.ca/spot/${spotId}`);
    expect(s.version(spotId)).toBe(1);
  });

  it('G2: a stranger gets NOT_FOUND', async () => {
    const s = setup();
    const spotId = await s.plate('draft');
    expect((await s.qrOf(STRANGER, spotId))._unsafeUnwrapErr().code).toBe('SPOT.NOT_FOUND');
  });
});
