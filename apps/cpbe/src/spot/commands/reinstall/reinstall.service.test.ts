import { describe, expect, it } from 'vitest';
import { OWNER } from '../../application/spot-ports.in-memory.js';
import { spotSteps } from '../../application/spot-steps.in-memory.js';

describe('ReinstallSpotService', () => {
  it('E2: a removed plate on a new place keeps its id, gets a new installation and an empty card', async () => {
    const s = spotSteps();
    const spotId = await s.plate('removed');
    const before = s.spots.rows.get(spotId)?.installation?.id;
    expect(
      (await s.reinstall(OWNER, spotId, { latitude: 1, longitude: 2, address: 'B' })).isOk(),
    ).toBe(true);
    const row = s.spots.rows.get(spotId);
    expect(row?.installation?.id).not.toBe(before);
    expect(row?.installation?.content.photoIds).toEqual([]);
    expect(row?.status).toBe('installed');
  });
});
