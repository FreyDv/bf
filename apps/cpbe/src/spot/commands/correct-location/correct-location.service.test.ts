import { describe, expect, it } from 'vitest';
import { OWNER } from '../../application/spot-ports.in-memory.js';
import { spotSteps } from '../../application/spot-steps.in-memory.js';

describe('CorrectSpotLocationService', () => {
  it('B8: corrects the coordinates of the same installation', async () => {
    const s = spotSteps();
    const spotId = await s.plate('active');
    const installation = s.openInstallation(spotId);
    expect(
      (
        await s.correctLocation(OWNER, spotId, { latitude: 10, longitude: 20, address: ' ул. ' })
      ).isOk(),
    ).toBe(true);
    const row = s.spots.rows.get(spotId);
    expect(row?.installation?.id).toBe(installation);
    expect(row?.installation?.location).toMatchObject({
      latitude: 10,
      longitude: 20,
      address: 'ул.',
    });
    expect(row?.status).toBe('active');
  });
});
